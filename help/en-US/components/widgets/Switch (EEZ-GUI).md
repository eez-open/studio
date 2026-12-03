# DESCRIPTION

`Switch` Widget is used when we want a turn ON or turn OFF option.

With `Label` or `On/Off text` the Widget is a row: the label at the left, the `On` or `Off` text, and the switch at the right. A click anywhere in the row changes the switch.

# PROPERTIES

## Data

Boolean variable in which `true` is stored when the switch is ON and `false` when the switch is OFF.

## Default style

Style used when rendering of the Widget.

## Label

A text (an expression) drawn at the left of the Widget in `Label style`, e.g. the name of the option. The switch is then drawn at the right of the Widget.

## On/Off text

If checked, the text `On` or `Off` is drawn left of the switch, in `On/Off text style`. The room for the text is as wide as the longer of the two texts, so the label doesn't move when the switch changes.

## Enabled

If the calculated expression is false, the switch is drawn in the `disabled` state of its styles and it can't be changed. It can be left blank, in which case the switch can always be changed.

## Label style

Style used to render `Label`. If not set, the `Default style` is used.

## On/Off text style

Style used to render the `On`/`Off` text: its `checked` state is used when the switch is ON. If not set, the `Default style` is used. This property is shown only when `On/Off text` is checked.

# INPUTS [EMPTY]

# OUTPUTS [EMPTY]

# EXAMPLES

-   _eez-gui-widgets-demo_
