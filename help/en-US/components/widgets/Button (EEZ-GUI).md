# DESCRIPTION

This Widget is used when an action needs to be performed via the GUI, clicking on it generates a `CLICKED` event, which in this case is added to the list of event handlers by default. The widget has two states enabled and disabled, which is set via the `Enabled` property. Each state has its own style, `Default` style for the enabled state and `Disabled` style for the disabled state.

`Text`, `DisplayData` and `Button` are three names of the same Widget, and every property works in all three. The name chooses which properties the _Properties_ panel shows: `Text` shows only the basic ones, `DisplayData` also `Display option`, `Refresh rate`, `Display unit`, `Precision`, `Label`, `Icon`, `Trailing icon` and `Enabled`, and `Button` also `Icon`, `Trailing icon` and `Enabled`. A property that has a value is always shown. To use a property that is not shown, change the Widget to another name with _Change to_ in its context menu: no property value is lost.

# PROPERTIES

## Label

The text that will be displayed inside the button. This is an expression, so a fixed text is entered in quotation marks.

Note: the Button also has the `Label` property of the `DisplayData` Widget, with the same name: a text drawn above or left of the button text (see `Label position`), in `Label style`. It is shown in the _Properties_ panel only when it is set.

## Default style

Style to be used for rendering if the Widget is enabled.

## Name

If the button text is an expression that cannot be calculated during editing, then the text displayed in the editor can be set here. Also, this text will be displayed in the _Widgets Structure_ panel.

## Text [EMPTY]


## Preview

A text that the editor shows in the Widget instead of the button text, to see how the Widget looks with it. It is not used at runtime.

## Fit to content

Defines whether the size of the Widget is set by its content, measured with the fonts of its styles and the padding and the borders of the `Default style`:

-   `None` – the size is set by the `Width` and `Height` properties.
-   `Width` – the width is set by the content.
-   `Height` – the height is set by the content.
-   `Both` – the width and the height are set by the content.

At runtime the size follows the content when the text changes.

## Label style

Style used to render `Label` (the text above or left of the button text): its font, its color and its padding, and with `Label position` set to `Top` also its horizontal alignment. If not set, the label is drawn in the font and the color of the `Default style`.

## Unit style

Style used to render the unit with the `Value and unit` display option: its font and its color, and its left padding as the gap between the value and the unit. The unit is drawn after the value, on the same baseline. If not set, the unit is drawn in the `Default style`, a space after the value.

## Icon style

Style used to render `Icon`: its font and its color, and its left and right padding as the space around the icon (the gap to the next part of the Widget). The style is added when `Icon` is set. If not set, the `Default style` is used.

## Trailing icon style

Style used to render `Trailing icon`: its font and its color, and its left and right padding as the space around the icon. The style is added when `Trailing icon` is set. If not set, the `Default style` is used.

## Display option

If the calculated button text is a floating point number, then with this property we can choose which part of the number is displayed (the examples are for `12.345 V`):

-   `All` – the entire number, e.g. `12.345 V`.
-   `Integer` – only the whole part (integer), e.g. `12`.
-   `Fraction and unit` – the decimals and the unit, e.g. `.345 V`.
-   `Fraction` – only the decimals (fraction), e.g. `.345`.
-   `Unit` – only the unit, e.g. `V`.
-   `Integer and fraction` – the number without the unit, e.g. `12.345`.
-   `Integer, unit and fraction` – the integer part in the font of the `Default style`, and right of it the unit above the decimals, both in `Unit and fraction font`.
-   `Value and unit` – the number in the `Default style` and after it the unit in `Unit style`, on the same baseline.

## Unit and fraction font

The font of the unit and the decimals with the `Integer, unit and fraction` display option, usually smaller than the font of the `Default style`. This property is shown only with that display option.

## Refresh rate

This property defines how often the content of this widget will be refreshed. It is set in milliseconds. If the button text changes with a high frequency and if the content of this widget is renewed with that frequency (e.g. if the Refresh rate is set to `0`) then it will be a problem to see that content, therefore it is recommended to increase the Refresh rate, eg. at 200 ms.

## Display unit

An expression with the name of a unit, e.g. `"mA"`. A number is shown in this unit with the decimals of `Precision`, and it is not scaled to another unit, e.g. `0.0123 A` with the precision `0.1` is shown as `12.3 mA`. A number without a unit is taken as a number in this unit, and a value of another quantity keeps its unit.

This property has an effect only together with `Precision`, or with a value that has its own number of decimals (e.g. a BB3 module field with a resolution). Otherwise the value is shown as it is.

## Precision

The smallest step of the shown number, in `Display unit` (if not set, in the unit of the value): the number is shown with as many decimals as the precision has, e.g. `12.000 V` for 12 V with the precision `0.005`. If not set, the number is shown with its own decimals.

## Label

The text that will be displayed inside the button. This is an expression, so a fixed text is entered in quotation marks.

Note: the Button also has the `Label` property of the `DisplayData` Widget, with the same name: a text drawn above or left of the button text (see `Label position`), in `Label style`. It is shown in the _Properties_ panel only when it is set.

## Label position

Where `Label` (the text above or left of the button text) is drawn:

-   `Top` – above the button text (default). The label is aligned horizontally by `Label style`.
-   `Left` – at the left of the Widget, and the button text in the rest of the Widget. The label and the button text are centered on each other vertically. A button text that doesn't fit is cut, so it is never drawn over the label.

## Icon

A text (an expression) drawn at the left of the button, before the label and the button text, in the font and the color of `Icon style`, usually a glyph of an icon font. The icon is centered in a square of the height of its font. An empty text means no icon.

## Trailing icon

Like `Icon`, but drawn at the right of the button, after the button text, in `Trailing icon style`, e.g. an arrow on a button that opens another page.

## Enabled

If it is true, then the button is enabled, otherwise it will be disabled: it is drawn in the `disabled` state of its styles and its action doesn't run. It can be left blank, in which case the button is always enabled.

# INPUTS [EMPTY]

# OUTPUTS [EMPTY]

## CLICKED

# EXAMPLES

* _eez-gui-widgets-demo_
