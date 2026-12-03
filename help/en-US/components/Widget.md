# PROPERTIES

## Resizing

If the page where this Widget is located has the "Scale to fit" option enabled, then this option can be used to control how the position and size of the widget will be calculated when scaling the page:

![Alt text](./images/widget_resizing.png)

With the _Pin to edge_ option we can fix the top, right, bottom and left edge of the Widget in relation to the page when it changes its original dimension because the _Scale to fit_ option is selected. E.g. if we selected _Pin to top edge_ then the distance between the top edge of the page and the top edge of the Widget will always be the same, in other words the Top position does not change the value. If _Pin to top edge_ is not selected, then the Top position will scale proportionally as the page height scales.

Using the _Fix size_ option, we can fix the width/height of the Widget, i.e. if this option is selected the width/height will always be the same, and if not selected the width/height will scale proportionally as the page height scales.

Note: If _Pin to left edge_ and _Pin to right edge_ are selected, then the _Fix width_ option will be disabled, and conversely if _Fix width_ is selected, then both _Pin to left edge_ and _Pin to right edge_ cannot be selected, because both cannot be satisfied. The same applies to _Pin to top edge_ and _Pin to bottom edge_ and _Fix width_.

## Grow

This property exists only for a Child widget of a Container with the `Row` or `Column` layout. If checked, the Widget takes the free space of the row (in width) or of the column (in height), the space that the other Child widgets don't take. When more Child widgets grow, they share the free space equally. When at least one Child widget grows, there is no free space left, so the `Justify content` property of the Container has no effect.

## Align self

This property exists only for a Child widget of a Container with the `Row` or `Column` layout. It defines where the Widget is placed in the other direction (vertically in a row, horizontally in a column):

-   `Auto` – as set by the `Align items` property of the Container.
-   `Start` – at the top in a row, at the left in a column.
-   `Center` – in the center.
-   `End` – at the bottom in a row, at the right in a column.
-   `Stretch` – the Widget gets the height of the row or the width of the column.
-   `Baseline` – in a row, the Widget is placed so that the baseline of its text is in line with the baselines of the other Child widgets. A Widget without text uses its bottom edge as its baseline. In a column it is the same as `Start`.

## Visible

If the calculated expression is true then the Widget is visible, and if it is false then the Widget is hidden. It can be left blank, in which case the Widget is always visible.

## Preset

The name of the widget preset from which this Widget was made. This property is shown only for a Widget that was made from a preset, and it cannot be changed.

A preset is a Widget with property values (its styles, its size, ...) saved under a name. It is defined in the _Widget Presets_ list in the _EEZ GUI_ section of the project settings, or with _Save as Preset..._ in the context menu of a Widget. A preset with the name of a Widget (e.g. `Button`) gives that Widget its default property values, and a preset with another name is added to the _Presets_ group of the Components Palette. There is no link between the Widget and the preset: when the preset is changed later, the Widgets made from it don't change.

## Variant

It selects the style variant of the Widget.

A style variant is a named version of the styles of the project, e.g. `warning` or `selected`. Variants are defined in the _Style Variants_ list in the _EEZ GUI_ section of the project settings. For a style, a variant style can be defined for each variant: a style with the `Variant` property set to that variant and the `Use style` property set to the base style, which holds only the properties that are different in that variant. When the Widget has a variant, every style of the Widget that has a variant style for that variant is drawn with the properties of the variant style.

The following options are available:

-   empty – the Widget has the variant of its parent Container (default).
-   a variant – the Widget always has this variant, and its Child widgets with an empty `Variant` have it too.
-   `None` – the Widget has no variant, also when its parent Container has one.

`Variant rules` can choose the variant from data, then this property is used only when no rule applies.

## Variant rules

It is a list of rules that choose the variant of the Widget (see `Variant`) from data. Each rule has these properties:

-   `Variant` – a style variant, or `None` for no variant.
-   `Condition` – an expression of the type `boolean`.

The Widget has the variant of the first rule whose condition is true. If no condition is true, the `Variant` property is used. For example, a value can be drawn in the `warning` variant with the condition `voltage > voltage_limit`.

## Style ui [EMPTY]

## Hide "Widget is outside of its parent" warning

Check when we want to hide "Widget is outside of its parent" warning message(s).

## Locked [EMPTY]

## Hidden in editor [EMPTY]

## Timeline [EMPTY]

## Keyframe editor [EMPTY]

## Tab title

If this widget is a child of a container with layout set to `Docking Manager`, use this property to set the title of the tab that contains this widget.

## Event handlers

List of event handler definitions. During execution, the widget can generate certain events (e.g. the `CLICKED` event is generated when the touchscreen is pressed and released within the Widget) and through this list we can specify the method of event processing. We must define these properties for each event handler:

-   `Event` – Event that is processed, e.g. `CLICKED`.
-   `Handler type` – There are two options: `Flow` or `Action`. If `Flow` is selected, a flow output will be added through which the event is processed, and if `Action` is selected, then it is necessary to specify which User action will be performed during event processing.
-   `Action` - If the `Handler type` is set to `Action`, then here we need to enter the name of the User action that will be performed during the processing of the selected event.

## Output widget handle

If enabled then a new output named `@Widget` will be added. In runtime, upon a widget creation, a value of type `widget` will be sent through this output. This value can be used in other parts of the flow when reference to the widget is required. One such example is `AddToInstrumentHistory` action component when `Plotly` is selected for the `Item type` property. Then it is necessary to set the property `Plotly widget` to the reference to LineChart widget.
