# DESCRIPTION

This widget is work in progress, it means that you can add it to your project and Studio will generate all the code for its creation, but for anything more than that you should do it in your custom code, for example after `ui_init()` has been called.

[More info](https://docs.lvgl.io/master/widgets/msgbox.html)

# PROPERTIES

## Buttons

The buttons of the message box. Each button is a `MessageBoxButton` Widget with its `Text`, `Close button` and event handlers (e.g. for the `CLICKED` event). The buttons are also the Child widgets of the MessageBox in the _Widgets Structure_ panel, where all their properties can be edited. The MessageBox sets the position and the size of its buttons.

## Title

The title of the message box. If empty, the message box has no title.

## Title type

Select between `Literal` and `Translated Literal`. With `Translated Literal` the generated source code passes the `Title` through the `_()` translation macro.

## Text

The text of the message box. If empty, the message box has no text.

## Text type

Select between `Literal` and `Translated Literal`. With `Translated Literal` the generated source code passes the `Text` through the `_()` translation macro.

# INPUTS [EMPTY]

# OUTPUTS [EMPTY]

# EXAMPLES [EMPTY]
