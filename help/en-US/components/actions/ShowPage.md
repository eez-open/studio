# DESCRIPTION

This Action sets a new active page: the previous page will be hidden and the new page will be displayed.

# PROPERTIES

## Page

The name of the new page to be displayed.

## Mode

This property exists only in the EEZ-GUI projects, because only they have a page stack. It defines how the page is shown:

-   `Replace` – the page replaces the active page, the page on the top of the page stack (default).
-   `Push` – the page is put on the top of the page stack. The active page stays on the stack under the new page, and it becomes active again when the new page is removed from the stack.
-   `Set` – the page stack is cleared and the page is the only page on it.

In the other project types the page always replaces the active page.

# INPUTS

## seqin

A standard sequence input.

# OUTPUTS

## seqout

A standard sequence output.

# EXAMPLES [EMPTY]
