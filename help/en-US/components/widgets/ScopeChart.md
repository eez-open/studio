# DESCRIPTION

`ScopeChart` Widget draws the screen of an oscilloscope: a grid of divisions, the traces of the trace fields of the module and the markers at the edges. It exists only in the BB3 module projects.

A trace field is a BB3 module field of the type `uint32` with the direction `Output` and with `Trace` turned on in its _BB3 Module Field_ section. The module captures a waveform, reduces it to the points of the field (`Trace points`) and sends the traces of all its trace fields together, as one capture. BB3+ keeps the last complete capture and the Widget draws it. The value of a trace field is the number of the capture BB3+ shows.

A trace point is the min and the max of what it covers, in divisions from the middle of the Widget, up is positive. The first point is at the left edge and the last point at the right edge. A point whose min and max differ is drawn as a vertical line, so a narrow spike still shows.

The background color of the style is the background of the Widget, the border color of the style is the grid, and the font of the style is the font of the marker labels. A label is drawn in the background color, on the color of its marker.

# PROPERTIES

## Data [EMPTY]


## Horizontal divisions

The number of divisions across the Widget, from 1 to 50. 10 by default.

## Vertical divisions

The number of divisions down the Widget, from 1 to 50. 8 by default.

The grid has a dot at each fifth of a division. The middle lines have ticks at the fifths of a division.

## Traces

List of the traces. At most 8 traces are drawn. Each trace has these properties:

-   `Trace field` – the trace field.
-   `Color` – the color of the trace. If empty, the color of the field is used (the `Color` of the BB3 module field).
-   `Visible` – an expression: if false, the trace is not drawn, e.g. `ch[1].enabled`.

## Markers

List of the marks at the edges of the Widget, e.g. the 0 V level of a channel, the trigger level or the trigger point. At most 16 markers are drawn. Each marker has these properties:

-   `Side` – the edge: `Left` or `Right` for a level, `Top` or `Bottom` for a time.
-   `Position` – an expression: divisions up from the middle (`Left`, `Right`) or right from the middle (`Top`, `Bottom`). A position beyond the edge of the Widget is drawn at the edge, pointing out of it.
-   `Color` – the color of the marker.
-   `Label` – a short text in the marker, e.g. `1` for channel 1 or `T` for the trigger.
-   `Line across the chart` – a dashed line in the color of the marker across the Widget, at the position.
-   `Visible` – an expression: if false, the marker is not drawn.

# INPUTS [EMPTY]

# OUTPUTS [EMPTY]

# EXAMPLES

-   _Demo Scope_ module (`modules/module-demo-scope` in `eez-bb3plus-cm5-firmware`): its slot view pages have a `ScopeChart` Widget with a trace for each channel, a marker on the left edge for the 0 V level of each channel, and the trigger level and the trigger point on the right and the top edges.
