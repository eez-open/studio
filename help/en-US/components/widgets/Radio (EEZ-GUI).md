# DESCRIPTION

`Radio` Widget is used in radio groups — collections of radio buttons describing a set of related options. Only one radio in a given group can be selected at the same time. In a group, each radio has a different `Value` property and the same `Data` property. It draws a circle with the `Text` right of it, and a dot in the circle when the radio is selected. A click on the Widget stores its `Value` in `Data`.

# PROPERTIES

## Data

The variable of the radio group: the `Value` of the selected radio is stored in it.

## Default style

Style used when rendering of the Widget. The circle and the text are drawn in its color and its font (the circle is three quarters of the font height), and they are placed in the Widget like a text, by the alignment of the style. When the radio is selected, the `checked` state of the style is used.

## Value

The value which will be stored in `Data` when this radio is selected. Also, by comparing this value with `Data` it is decided if this radio is selected or not: texts are compared as texts, all other values as numbers (e.g. an enum member and an integer with the same value are equal).

## Text

The text drawn right of the circle. This is an expression, so a fixed text is entered in quotation marks.

# INPUTS [EMPTY]

# OUTPUTS [EMPTY]

# EXAMPLES [EMPTY]
