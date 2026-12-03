# DESCRIPTION

This Widget displays the default value through the `Data` property as a bar and as text (if selected). Also, if set, it will show two lines at the default positions (`Threshold1` and `Threshold2`), e.g. to mark some critical values.

When `Scale`, `Thickness`, `Threshold1 marker` or `Zone to threshold1` is set, the bar is drawn as a track: inside the padding of the `Default style`, with the corners rounded by the border radius of that style, the bar in its color and the rest of the track in its background color. The text of `Display value` is then drawn in the track, after the end of the bar if it fits there, otherwise inside the bar at its end.

# PROPERTIES

## Data

This is the value within the range `[Min, Max]` for which the bar and text will be rendered.

## Default style

Style used when rendering of the Widget.

## Orientation

Defines the orientation of the Widget, the following options are available:

- `Left right` – as the value set through `Data` increases from Min to Max, the bar inside the graph also increases from the left side to the right side.
- `Right left` – the bar grows from right to left
- `Top bottom` – the bar grows from top to bottom
- `Bottom top` – the bar grows from bottom to top

## Display value

When checked, `Data` value will also be displayed as text.

## Threshold1

An optional value within the range `[Min, Max]` at whose position a line will be drawn in the default style (`Threshold1`). It is used to mark some critical/important value within the bar graph.

## Threshold2

An optional value within the range `[Min, Max]` at whose position a line will be drawn in the default style (`Threshold2`). It is used to mark some critical/important value within the bar graph.

## Min

The minimum value that `Data` can contain.

## Max

The maximum value that `Data` can contain.

## Refresh rate

Similar to the case of the `DisplayData` Widget, it defines the speed at which the text will be refreshed.

## Scale

If checked, ticks with numbers are drawn next to the bar: below a horizontal bar, left of a vertical bar. The numbers go from `Min` to `Max` in steps of 1, 2, 2.5 or 5 times a power of 10, as many as fit (at most 6 steps). With a horizontal bar, the unit of `Data` is written after the last number. The ticks and the numbers are drawn in the font and the color of `Scale style`.

## Thickness

The height of a horizontal bar or the width of a vertical bar, in pixels. If not set (or `0`), the bar takes all the room that the scale and the marker leave.

## Threshold1 marker

If checked, `Threshold1` is marked with a triangle that points at it (above a horizontal bar, right of a vertical bar), and its line is 2 pixels wide and a little longer than the bar is wide. The line and the triangle are drawn in the color of `Threshold1 style`.

## Threshold1 label

A text (an expression) drawn next to the triangle of `Threshold1 marker`, in the font and the color of `Threshold1 style`, e.g. the value of the threshold. It is used only when `Threshold1 marker` is checked.

## Zone to threshold1

If checked, the part of the track between the end of the bar and `Threshold1` is filled with the color of the bar, dimmed, so it is seen how far the value is from the threshold.

## Text style

Style used to render the text inside the Widget.

## Threshold1 style

Style used to render the `Threshold1` value.

## Threshold2 style

Style used to render the `Threshold2` value.

## Scale style

Style used to render the ticks and the numbers of `Scale`: its font and its color are used. The style is added when `Scale` is checked.

# INPUTS [EMPTY]

# OUTPUTS [EMPTY]

# EXAMPLES

* _eez-gui-widgets-demo_
