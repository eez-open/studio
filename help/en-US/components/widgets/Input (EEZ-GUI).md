# DESCRIPTION

The widget is used when we want to enter a number or text. In order for this widget to work, the project must define a page for entering text and a page for entering numbers. See some of the examples listed under _Examples_ of how these pages are defined.

# PROPERTIES

## Data

The variable in which the entered number or text will be stored.

## Default style

Style used when rendering of the Widget.

## Input type

Choose whether `Number` or `Text` is entered.

## Min

If `Input type` is set to `Number` then this number represents the minimum number that needs to be entered, and if it is set to `Text` then this property represents the minimum number of characters that need to be entered.

## Max

If `Input type` is set to `Number` then this number represents the maximum number that needs to be entered, and if it is set to `Text` then this property represents the maximum number of characters that need to be entered.

## Default value

If `Input type` is set to `Number` then this property defines the default number, in `Unit` like `Min` and `Max`. The firmware can offer it when the number is entered, e.g. the number keypad of BB3+ sets it with its default key.

## Precision

If `Input type` is set to `Number` then this property defines the precision of the entered number. If a number with higher precision (more decimal places) is entered, then the number will be rounded to this precision. For example if we set it to `0.01` then the number will be rounded to two decimal places.

## Unit

If `Input type` is set to `Number` then this property defines the unit that will be used, i.e. printed to the right of the numerical value.

## Display unit

If `Input type` is set to `Number` then this property defines the unit in which the number is shown in the Widget, as an expression with the name of a unit, e.g. `"mA"`. The number is shown with the decimals of `Precision` in that unit, and it is not scaled to another unit, e.g. with `Unit` set to `A`, `Precision` to `0.001` and `Display unit` to `"mA"`, the number `0.123` is shown as `123 mA`. If not set, the number is shown in `Unit`. The number is still entered in `Unit`.

Set it to `"auto"` to show the number in the unit that fits it, with as many decimals as it needs, e.g. a timebase with `Unit` set to `s`: `0.0005` is shown as `500 us` and `0.00000002` as `20 ns`. `Precision` is then used only to enter the number and as the encoder step.

## Ranges

If `Input type` is set to `Number` then this property gives the ranges of the number, e.g. of an analog output that can be set to 0 to 5 V, 0 to 10 V or 4 to 20 mA. It is an expression of the array of their names, e.g. a constant variable of type `array:string`. The number keypad can select the range together with the number, e.g. the keypad of BB3+ has a key for each range. When the array is empty, the Widget has no ranges.

`Min`, `Max`, `Default value`, `Precision`, `Unit` and `Info` can then be arrays with an element for each range, e.g. `Unit` can be `["V", "V", "A"]`. A property that is not an array is the same in all ranges.

The name of the selected range is drawn in the font of `Label` and the color of the number. Where it is depends on `Label position`:

-   `Top` – at the right end of the line of `Label`.
-   `Left` – under `Label`, or after it when the Widget is too low for two lines.

## Selected range

The variable with the index of the selected range in `Ranges`. When the number is entered, the range is written first and then the number.

## Info

If `Input type` is set to `Number` then this property is a text (an expression) that describes the number, e.g. `"Output voltage"`. The firmware can show it while the number is entered, e.g. the number keypad of BB3+ shows it in its info line, before the range `[Min - Max]`.

## Password

If `Input type` is set to `Text` and a password is entered, then this property should be enabled so that `*` is displayed instead of characters when entering the password.

## Label

A text (an expression) drawn above the value, or left of it (see `Label position`), in `Label style`, e.g. the name of the value.

## Label position

Where `Label` is drawn:

-   `Top` – above the value (default). The label is aligned horizontally by `Label style`.
-   `Left` – at the left of the Widget, and the value in the rest of the Widget. The label and the value are centered on each other vertically. A value that doesn't fit is cut, so it is never drawn over the label.

## Small unit

If `Input type` is set to `Number` and `Label` is set, then the unit is drawn in the font of `Label style`, smaller than the number. If not enabled, the unit has the font of the number.

## Icon

A text (an expression) drawn at the left of the Widget, before the label and the value, in the font and the color of `Icon style`, usually a glyph of an icon font. The icon is centered in a square of the height of its font. An empty text means no icon.

## Trailing icon

Like `Icon`, but drawn at the right of the Widget, after the value, in `Trailing icon style`.

## Label style

Style used to render `Label`: its font, its color and its padding, and with `Label position` set to `Top` also its horizontal alignment. The bottom padding is the gap between the label and the top of the digits of the value. If not set, the label is drawn in the font and the color of the `Default style`.

## Icon style

Style used to render `Icon`: its font and its color, and its left and right padding as the space around the icon (the gap to the next part of the Widget). The style is added when `Icon` is set. If not set, the `Default style` is used.

## Trailing icon style

Style used to render `Trailing icon`: its font and its color, and its left and right padding as the space around the icon. The style is added when `Trailing icon` is set. If not set, the `Default style` is used.

# INPUTS [EMPTY]

# OUTPUTS [EMPTY]

# EXAMPLES

* _eez-gui-widgets-demo_
* _stm32f469i-disco-eez-flow-demo_
