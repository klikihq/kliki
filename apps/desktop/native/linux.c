/* Mouse presses and windows on X11. Wayland doesn't let programs see either. See README.md. */
#include <X11/Xatom.h>
#include <X11/Xlib.h>
#include <X11/Xutil.h>
#include <X11/extensions/XInput2.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

static Display *display;
static Window root;

static double now(void) {
  struct timeval t;
  gettimeofday(&t, NULL);
  return t.tv_sec * 1000.0 + t.tv_usec / 1000.0;
}

/* When a press happened. This program may have been busy with the windows since. */
static double when(Time time) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  unsigned int ms = (unsigned int)(t.tv_sec * 1000ULL + t.tv_nsec / 1000000);
  /* The X server counts milliseconds on the same clock, in 32 bits. One elsewhere has its own. */
  unsigned int ago = ms - (unsigned int)time;
  return now() - (ago <= 2000 ? ago : 0);
}

/* Windows come and go while they are being read. */
static int ignore_error(Display *d, XErrorEvent *e) {
  (void)d;
  (void)e;
  return 0;
}

typedef struct {
  char *data;
  size_t length, size;
} Text;

static void add(Text *t, const char *s, size_t n) {
  if (t->length + n + 1 > t->size) {
    t->size = (t->length + n + 1) * 2;
    t->data = realloc(t->data, t->size);
    if (!t->data) exit(1);
  }
  memcpy(t->data + t->length, s, n);
  t->length += n;
  t->data[t->length] = 0;
}
static void add_text(Text *t, const char *s) { add(t, s, strlen(s)); }

static void add_json(Text *t, const char *s) {
  char code[8];
  add_text(t, "\"");
  for (; *s; s++) {
    unsigned char c = (unsigned char)*s;
    if (c == '"' || c == '\\') {
      add_text(t, "\\");
      add(t, s, 1);
    } else if (c < 0x20) {
      snprintf(code, sizeof code, "\\u%04x", c);
      add_text(t, code);
    } else {
      add(t, s, 1);
    }
  }
  add_text(t, "\"");
}

static unsigned char *property(Window w, const char *name, Atom type, unsigned long *count) {
  Atom actual;
  int format;
  unsigned long left;
  unsigned char *value = NULL;
  *count = 0;
  if (XGetWindowProperty(display, w, XInternAtom(display, name, False), 0, 65536, False, type,
                         &actual, &format, count, &left, &value) != Success)
    return NULL;
  if (value && !*count) {
    XFree(value);
    return NULL;
  }
  return value;
}

static void add_window(Text *out, Window w) {
  XWindowAttributes a;
  if (!XGetWindowAttributes(display, w, &a) || a.map_state != IsViewable || a.class == InputOnly) return;
  /* What the desktop lays over everything. */
  if (a.override_redirect && a.depth == 32 && a.width >= DisplayWidth(display, 0) &&
      a.height >= DisplayHeight(display, 0))
    return;
  int x = 0, y = 0;
  Window child;
  XTranslateCoordinates(display, w, root, 0, 0, &x, &y, &child);
  int width = a.width, height = a.height;
  unsigned long n;
  /* The title bar belongs to the window. */
  long *frame = (long *)property(w, "_NET_FRAME_EXTENTS", XA_CARDINAL, &n);
  if (frame && n == 4) {
    x -= (int)frame[0];
    y -= (int)frame[2];
    width += (int)(frame[0] + frame[1]);
    height += (int)(frame[2] + frame[3]);
  }
  if (frame) XFree(frame);
  long *pid = (long *)property(w, "_NET_WM_PID", XA_CARDINAL, &n);
  char *title = (char *)property(w, "_NET_WM_NAME", XInternAtom(display, "UTF8_STRING", False), &n);
  XClassHint class = {0};
  XGetClassHint(display, w, &class);
  char line[200];
  if (out->data[out->length - 1] != '[') add_text(out, ",");
  snprintf(line, sizeof line, "{\"id\":%lu,\"pid\":%ld,\"x\":%d,\"y\":%d,\"w\":%d,\"h\":%d,\"solid\":%s,\"app\":",
           w, pid ? *pid : 0, x, y, width, height, a.depth == 32 ? "false" : "true");
  add_text(out, line);
  add_json(out, class.res_class ? class.res_class : "");
  add_text(out, ",\"title\":");
  add_json(out, title ? title : "");
  add_text(out, "}");
  if (pid) XFree(pid);
  if (title) XFree(title);
  if (class.res_class) XFree(class.res_class);
  if (class.res_name) XFree(class.res_name);
}

static void windows(void) {
  static char *last;
  Text out = {0};
  add_text(&out, "[");
  /* Menus and tooltips aren't in the window manager's list, and are always in front. */
  Window parent, r, *children = NULL;
  unsigned int total = 0;
  if (XQueryTree(display, root, &r, &parent, &children, &total)) {
    for (unsigned int i = total; i-- > 0;) {
      XWindowAttributes a;
      if (XGetWindowAttributes(display, children[i], &a) && a.override_redirect &&
          a.class == InputOutput && a.width > 4 && a.height > 4)
        add_window(&out, children[i]);
    }
    if (children) XFree(children);
  }
  unsigned long n;
  Window *list = (Window *)property(root, "_NET_CLIENT_LIST_STACKING", XA_WINDOW, &n);
  if (!list) list = (Window *)property(root, "_NET_CLIENT_LIST", XA_WINDOW, &n);
  for (unsigned long i = n; list && i-- > 0;) add_window(&out, list[i]);
  if (list) XFree(list);
  add_text(&out, "]");
  if (last && !strcmp(last, out.data)) {
    free(out.data);
    return;
  }
  printf("{\"t\":\"windows\",\"at\":%.0f,\"list\":%s}\n", now(), out.data);
  free(last);
  last = out.data;
}

int main(void) {
  int opcode, event, error, major = 2, minor = 2;
  display = XOpenDisplay(NULL);
  if (!display || !XQueryExtension(display, "XInputExtension", &opcode, &event, &error) ||
      XIQueryVersion(display, &major, &minor) != Success) {
    printf("{\"t\":\"failed\"}\n");
    return 1;
  }
  setvbuf(stdout, NULL, _IOLBF, 0);
  XSetErrorHandler(ignore_error);
  root = DefaultRootWindow(display);
  unsigned char bits[XIMaskLen(XI_LASTEVENT)] = {0};
  XISetMask(bits, XI_RawButtonPress);
  XIEventMask mask = {XIAllMasterDevices, sizeof bits, bits};
  XISelectEvents(display, root, &mask, 1);
  XFlush(display);
  printf("{\"t\":\"ready\",\"names\":false}\n");

  int presses = 0;
  double next = 0;
  for (;;) {
    while (XPending(display)) {
      XEvent e;
      XNextEvent(display, &e);
      if (e.type != GenericEvent || e.xcookie.extension != opcode ||
          !XGetEventData(display, &e.xcookie))
        continue;
      int button = ((XIRawEvent *)e.xcookie.data)->detail;
      double at = when(((XIRawEvent *)e.xcookie.data)->time);
      XFreeEventData(display, &e.xcookie);
      if (button < 1 || button > 3) continue; /* 4 and up is scrolling */
      Window r, c;
      int x, y, wx, wy;
      unsigned int m;
      XQueryPointer(display, root, &r, &c, &x, &y, &wx, &wy, &m);
      printf("{\"t\":\"press\",\"n\":%d,\"x\":%d,\"y\":%d,\"button\":\"%s\",\"at\":%.0f}\n", ++presses,
             x, y, button == 1 ? "left" : button == 2 ? "middle" : "right", at);
    }
    if (now() >= next) {
      windows();
      next = now() + 100;
    }
    struct pollfd fds[2] = {{ConnectionNumber(display), POLLIN, 0}, {0, POLLIN, 0}};
    poll(fds, 2, 50);
    /* The recorder is gone. */
    char ignored[64];
    if (fds[1].revents && read(0, ignored, sizeof ignored) <= 0) return 0;
  }
}
