# DESCRIPTION

Use this Widget when you want to display the same Widget multiple times. This Widget has one Child widget under it, and the number of times it will be displayed depends on the `Data` property. Multiplied Widgets can be displayed by first filling rows or columns:

It wouldn't be very useful if multiplied Widgets always had the same content, that's why there is a system variable `$index` that tells us in which order the Widget is rendered. That variable is zero based, that means when its value is 0 then the first Widget is rendered, when its value is 1 then the second Widget is rendered and so on. That `$index` can then be used within the expression of the property of the Child widget, and in this way it is achieved that each rendered Widget has different content (e.g. the `Text` Widget can display a string that is taken from an array variable: `country_cities [$index].country`).

# PROPERTIES

## Data

Determines how many times the Child widget will be multiplied, i.e. the number of elements in the list. The value of this property can be an integer and then it is the number of elements, and if the value of this property is an array, then the number of elements in the list is equal to the number of elements in that array.

The value of this property can also be `struct:$ScrollbarState`. The same structure is used for the `ScrollBar` Widget, which can then be connected to the `List` Widget via the `struct:$ScrollbarState` variable and thus enable scrolling of the list in case the total number of list elements is greater than the number of elements that fit within the `List` Widget.

More about the `struct:$ScrollbarState` system structure can be found in the `ScrollBar` Widget documentation.

## Default style

Style used when rendering the background of the Widget. The list elements are laid out inside the border and the padding of the style; while the List scrolls they move under the padding, up to the border.

## Item widget

The Child widget. It is always at the position 0, 0, the first list element is drawn at the start of the area inside the border and the padding. Along the List the size of the list elements depends on `Fit items`.

## List type

Defines vertical or horizontal orientation.

## Gap

The distance in pixels between two list elements.

## Fit items

The size of the list elements along the List:

-   _None_: the size of the Child widget. The List scrolls if not all the elements fit in it.
-   _All items_: all the list elements fill the List: each element is made bigger or smaller along the List so that all of them fit in it, and the List doesn't scroll. If the size of the List isn't divisible, the elements differ in size by at most one pixel. The page editor shows as many elements as fit in the List with the size of the Child widget.
-   _Single item_: each element is as big as the area inside the border and the padding of the List, the List scrolls by one element. The Child widget then has the size of that area.

## Fit to content

For a List that is a Child widget of a row or column (not with _Single item_): its size is set by its elements, so the List shows all of them and doesn't scroll. For example a List with _Height_ in a column that scrolls: what is below the List moves when the number of the elements changes. The page editor shows as many elements as fit in the `Width` and `Height` of the List.

-   _None_: the size is set by the `Width` and `Height` properties.
-   _Width_: the width is set by the elements.
-   _Height_: the height is set by the elements.
-   _Both_: the width and the height are set by the elements.

# INPUTS [EMPTY]

# OUTPUTS [EMPTY]

# EXAMPLES

-   _eez-gui-widgets-demo_
-   _CSV_
-   _JSON_
-   _MQTT_
-   _Simple HTTP_
-   _Charts_
-   _Regexp String_
-   _Multi-Language_
