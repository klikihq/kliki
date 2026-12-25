# The desktop recorder

Records any program on macOS and Windows: click through it and get a draft demo with a step for every click,
with the screen as it was just before. For web pages the [browser recorder](extension.md) is the better choice,
because it can hide what you type.

## Install it

The installers come with each [release](https://github.com/klikihq/kliki/releases) since 0.3.0:

| System                       | File                                       |
| ---------------------------- | ------------------------------------------ |
| Mac with Apple's processor   | `desktop-recorder-…-mac-arm64.dmg`         |
| Mac with Intel's processor   | `desktop-recorder-…-mac-x64.dmg`           |
| Windows 10 and 11            | `desktop-recorder-…-win-x64.exe`           |
| Linux with X11, experimental | `desktop-recorder-…-linux-x86_64.AppImage` |

**The installers aren't signed yet**, so the system warns you, and the recorder doesn't update itself.
`SHA256SUMS` in the release and the signed proof described in [SECURITY.md](../SECURITY.md) show that a file is
the one GitHub built.

- **macOS:** open the recorder once, then go to **System Settings → Privacy & Security** and choose
  **Open Anyway**. After an update, macOS asks for the permissions below again.
- **Windows:** choose **More info → Run anyway**.

Start the recorder, enter your server's address and choose **Connect**. Your browser opens a page on your server
that asks you to approve it. A connected recorder can only make new demos as you. To disconnect it, use
**Settings** in the recorder or **Recorder** in the menu on your server.

## Permissions

| Permission               | Why                                                                          |
| ------------------------ | ---------------------------------------------------------------------------- |
| Screen Recording (macOS) | For the pictures. The recorder has to be started again afterwards            |
| Accessibility (macOS)    | To name what you click: "Click Save." Optional; without it captions say less |
| Microphone               | Only if you record your voice with a video                                   |

Windows needs no permission for pictures or names.

## Record

1. Choose a screen, draw an area, or pick one window. **Show me what will be recorded** outlines it.
2. Choose **Start recording** and click through your program. The control counts the steps.
3. Choose **Finish**, look through the pictures, and choose **Upload**. Until then nothing leaves your computer.

- **Menus that close when you move away:** press **Alt+Shift+S** to save the screen without a click. You can change
  the keys in **Settings**.
- **One window:** the recording follows it, also to another monitor. Its own menus and dialogs are recorded; other
  programs in front of it are painted over.
- **Video:** the recorder can film as well. Stop the film at any moment to make that picture a step. The film
  itself stays on your computer, where you can save it. To use it in a demo, choose **Add video** in the editor.
- **No control to be seen?** When the whole of your only screen is recorded on macOS 15 or later, the control would be
  in the pictures. Use the recorder's icon in the menu bar, or the shortcuts.
- **After a crash** or a lost connection, open the recorder again. What you had is still there.

## What stays out

- Clicks in, and windows of, the programs under **Settings → Programs to leave out**. Password managers and chat
  programs are on the list from the start.
- The recorder's own windows.
- What you type isn't listened to, and what is written in fields isn't read. **But it can be seen in the pictures.**
- Titles of windows. Only the program's name is kept.
- Emails and phone numbers in captions (an option, on by default). They can still be in the pictures.

**Before you start,** switch off notifications and close what nobody should see. **Before you upload,** blur or
cover names, amounts and other private details. The parts you hide are gone from the picture, not just covered.

## Limits

- Linux works only with X11, not with Wayland, and shows no names of buttons.
- The mouse pointer can be in the pictures.
- A quick second click can come before the program has drawn its answer. Such steps are marked for you to check.
- A program that runs as administrator hides its clicks from the recorder on Windows, unless the recorder does too.
