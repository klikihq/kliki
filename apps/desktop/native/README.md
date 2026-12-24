# Listeners

One small program per system. It tells the recorder where the mouse was pressed, what stands there and
which windows are open. It never listens to the keyboard. It ends when the recorder does.

It writes one JSON object per line:

```
{"t":"ready","names":true}
{"t":"press","n":1,"x":10,"y":20,"button":"left","at":1767225600000}
{"t":"element","n":1,"name":"Save","role":"button","secret":false,"x":4,"y":12,"w":60,"h":24}
{"t":"windows","at":1767225600000,"list":[{"id":7,"pid":42,"app":"Notes","title":"…","x":0,"y":0,"w":800,"h":600,"solid":true}]}
```

- `names`: whether the system lets it read the names of buttons.
- Windows are listed from front to back, whenever something about them changes. `solid` ones hide what is
  behind them.
- Coordinates are points on macOS and pixels on Windows and Linux, over all monitors together.
- `role` uses the web's names, such as `button`, `menuitem` and `textbox`. What is written in a field is never
  read. `secret` marks password fields.

`pnpm --filter @kliki/desktop build:native` builds the one for this computer.
