// A small program to record: every click changes its colour, so a picture shows
// exactly how many clicks came before it. Started twice by the tests, as two programs.
const { app, BrowserWindow } = require('electron');

const [title, x, y, width, height] = process.argv.slice(-5);
app.setName(title);
app.setPath('userData', `${process.env.SAMPLE_FOLDER}/${title}`);
app.disableHardwareAcceleration();
app.whenReady().then(() => {
  const window = new BrowserWindow({
    x: +x,
    y: +y,
    width: +width,
    height: +height,
    title,
    acceptFirstMouse: true,
  });
  // Stays in front of the program that is recorded.
  if (title === 'Secret') window.setAlwaysOnTop(true);
  window.setMenuBarVisibility(false);
  window.setBounds({ x: +x, y: +y, width: +width, height: +height });
  const page = `<title>${title}</title><body style="margin:0;height:100vh;background:rgb(0,0,120)">
    <button aria-label="Next ${title}" style="all:unset;display:block;width:100%;height:100%"></button>
    <script>let n=0;addEventListener('mousedown',()=>{n++;
    document.body.style.background='rgb('+n*20+',0,120)';document.title='${title} '+n})</script>`;
  window.loadURL(`data:text/html,${encodeURIComponent(page)}`);
  window.on('page-title-updated', (_e, now) => process.stdout.write(`${now}\n`));
});
