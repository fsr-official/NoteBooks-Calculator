# Desmos Calculator Capabilities

This document catalogs the capability categories listed on the Desmos page  
**“Full list of Desmos functions”**: <https://www.desmos.com/calculator/rlr1sstwye>

## Calculus

- **Derivatives (prime notation):** Compute derivatives using notation such as `f'(x)`.
- **Derivatives (Leibniz notation):** Compute derivatives using `d/dx` notation.
- **Integrals:** Evaluate definite integrals and work with integral expressions.

## Lists

- **List indexing, ranges, slices, and filters:** Access list elements, generate ranges, extract slices, and filter lists.
- **List reducers (list) → number:** Reduce a list to a single numeric value.
- **List double reducers (list, list) → number:** Reduce two lists together into a numeric result.
- **List parameterized reducers (list, number) → number:** Reduce a list using an additional numeric parameter.

## Programming and computation

- **Compiler functions:** Use Desmos’s compiler-related function capabilities.
- **Sum and Product:** Calculate sums and products over expressions or lists.
- **Functions that allow dot call:** Call supported functions using dot syntax, such as `list.method(...)`.
- **Ans:** Refer to the previous answer in a calculation.

## Probability and statistics

- **Distributions:** Define and use probability distributions.
- **Functions on distributions:** Perform operations on distributions.
- **Statistical display functions:** Create statistical visualizations and displays.
- **Random:** Generate random values or random behavior.

## Geometry and display

- **Colors:** Specify and manipulate colors for graph elements.
- **Mixed fractions:** Enter and display mixed fractions.
- **Polygon:** Define and work with polygons.
- **Trig Angle Multiplier:** Use trigonometric angle-multiplier functionality.

## Data analysis

- **Regressions:** Fit regression models to data.
- **Percent Of:** Calculate percentages or percentage-based relationships.

## Advanced and unsupported features

- **Unsupported functions:** Access functions that are not officially supported.
- **Functions without public bindings (fragile, use at your own risk):** Use internal or undocumented functions; these may change or break.
- **Misc bindings for fun (fragile):** Explore additional experimental bindings; these are also fragile and unsupported.

## Notes

- The page groups Desmos features by function family rather than documenting every individual function in the visible page text.
- Items labeled **unsupported** or **fragile** should not be relied on for stable, long-term projects because their behavior or availability may change.
