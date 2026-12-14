# Dense forms

Open [the 1,000-field example](../examples/playground/grid.html) at `/grid.html` on the playground dev server. Start it with `npm run dev`. In the main playground, choose **Two-way binding** and then **Try 1,000 fields**. Changes to the sample inventory last until you reset or reload the page. The example keeps every field mounted, so keyboard navigation and browser search can reach the entire form.

## Use the stylesheet

Import the optional CSS once and apply the class to the form. The core JavaScript entry has no automatic style import. The portable starter includes the same file.

```tsx
import '@bingo/core/form.css'

function Quantity(props: { name: string }) {
  let count = 1
  return (
    <label>
      {props.name}
      <input type="number" min="0" bind:value={count} />
      <span>{count < 0 ? 'Invalid' : 'Ready'}</span>
    </label>
  )
}

export default function Order() {
  return (
    <form class="bingo-form-grid">
      <Quantity name="Pens" />
      <Quantity name="Notebooks" />
    </form>
  )
}
```

The grid fits as many columns as the container allows. Each direct child label uses flex layout. Text and number inputs can shrink inside the label. A status span reserves at least six character widths when space permits. Short validation changes can then stay within the same cell. Long messages can still wrap and change row height.

Use a visible name and associate detailed validation with its control using `aria-describedby`. Include longer instructions or submission controls in a full-width row. Override the low-specificity defaults in your own stylesheet.

```css
.bingo-form-grid {
  --bingo-field-min: 20rem;
  --bingo-field-gap: 1rem;
}
.bingo-form-grid > footer {
  grid-column: 1 / -1;
}
```

Check wrapping with real labels, zoom levels and error messages. This layout changes geometry and can change how many fields fit above the fold. It does not defer validation, modify state scheduling or virtualize the DOM.

## Reproduce the checks

- `npm run test:grid` exercises the built example. `npm run test:touch` checks touch input and orientation changes in the main playground.
- `npm run bench:form-frames` repeats the original 1,000-field workload for native JavaScript, Bingo, the archived Bingo build, React, Vue and Solid. Each appears once at every position in six rounds per browser. Reports are written to `test-results/browsers/form-frames-firefox.md` and `test-results/browsers/form-frames-webkit.md`.
- `npm run bench:form-grid` compares the default and grid layouts on native JavaScript and Bingo. It uses four balanced orders for each of Firefox and WebKit. Both variants of an implementation use identical JavaScript. The harness targets the existing form with the stylesheet rules, checks all 1,000 controls have layout boxes and measures 12 input events per frame. See `test-results/browsers/form-grid.md` and its JSON companion. Run `node scripts/form-grid.mjs --verify` to recheck those samples without a browser.

The two experiments have different warmup schedules and sample orders. Compare results within each report. FPS here counts foreground animation callbacks in browser automation. Physical screens, mobile keyboards and input latency require separate device testing.
