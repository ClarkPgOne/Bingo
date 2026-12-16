# Dense forms

Open [the 1,000-field example](../examples/playground/grid.html) at `/grid.html` in the [repository playground](../README.md#run-the-playground). Start it with `npm run dev` from the repository root. In the main playground, choose **Two-way binding** and then **Try 1,000 fields**. Changes to the sample inventory last until you reset or reload the page. The example uses the optional offscreen rendering rules and keeps every field mounted, so keyboard navigation and browser search can reach the entire form. At widths up to 360px it uses an ordinary grid because WebKit can keep stale scroll widths for skipped controls after resizing.

## Automatic layout for large forms

Apps created with [the npm starter](getting-started.md#create-an-app) import `bingox/dense.css` before the app's styles. In an existing app, add this import to the client entry. It is a separate CSS file. The JavaScript entry does not inject styles.

```tsx
import 'bingox/dense.css'
```

In supporting browsers the rule activates when a plain form has at least 128 direct label children. Classless labels with an input immediately followed by a final status span become inline blocks. The browser can skip laying out offscreen controls until they approach the viewport. It keeps every control in the DOM and in keyboard order. The default estimates for unseen labels are 14rem wide and 1.5rem high. Set `--bingo-label-width` and `--bingo-label-height` for your design. Estimates can change as the user scrolls.

Use `data-bingo-layout="manual"` or a class on the form to opt out. Hidden and classed labels are left alone. Small forms, other label structures and browsers without the relevant CSS support keep their usual layout. Components with a fixed visual design can instead use the following explicit styles.

## Use the stylesheet

Import the optional CSS once and apply the class to the form. The core JavaScript entry has no automatic style import. The portable starter includes the same file.

```tsx
import 'bingox/form.css'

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

## Keep fields in inline flow

Use `bingo-form-inline` when the form should keep its normal text flow. Choose one layout per form. Each direct child label becomes an inline block, keeping its input and status together when the field moves to the next line. The form itself keeps its existing display mode.

```tsx
<form class="bingo-form-inline">
  <Quantity name="Pens" />
  <Quantity name="Notebooks" />
</form>
```

A label takes up to `15rem` of inline space by default. A direct child status span reserves at least `6ch` where space allows. Short validation changes can keep surrounding labels in place. A long message can still wrap, increase the line height and move later rows. Set the widths to suit your control sizes and translated messages.

```css
.bingo-form-inline {
  --bingo-field-size: 20rem;
  --bingo-status-width: 8ch;
}
```

## Let the browser skip offscreen work

For a long form with similarly sized fields, add `bingo-form-windowed` alongside `bingo-form-grid` or `bingo-form-inline`. Keep the same stylesheet import. The extra class only applies to direct child labels of a form with one of these layouts.

```tsx
<form class="bingo-form-grid bingo-form-windowed">
  <Quantity name="Pens" />
  <Quantity name="Notebooks" />
</form>
```

To keep labels in inline flow, use `<form class="bingo-form-inline bingo-form-windowed">` with the same stylesheet. Both layouts keep the controls in the document and preserve tab order.

When the browser supports both `content-visibility: auto` and remembered intrinsic sizes, it can skip rendering the contents of distant labels. All controls stay mounted and validation continues to run. Other browsers render the selected layout in full.

Before a field has been displayed, its estimated block size defaults to `1.5rem`. Set `--bingo-field-block-size` to the typical field height in your layout. Once a row has appeared the browser can reuse its measured size. Scroll positions can shift if the estimate is inaccurate or if messages wrap. Measuring every offscreen control can force the browser to lay out the whole form again.

Leave off `bingo-form-windowed` if labels must paint outside their bounds. Test focus rings, wrapping, keyboard navigation and jumps to invalid controls with your own content. This option applies no automatic changes to unstyled forms.

## Reproduce the checks

- `npm run test:grid` exercises the built example and verifies focus, keyboard navigation and field identity with the optional windowed class. It also checks narrow inline forms with and without offscreen rendering, including message wrapping and keyboard focus. `npm run test:touch` checks touch input and orientation changes in the main playground.
- `npm run bench:form-frames` repeats the original 1,000-field workload for native JavaScript, BingoX, the archived Bingo build, React, Vue and Solid. Each appears once at every position in six rounds per browser. Reports are written to `test-results/browsers/form-frames-firefox.md` and `test-results/browsers/form-frames-webkit.md`.
- `npm run bench:form-grid` compares the default and grid layouts on native JavaScript and BingoX. It uses four balanced orders for each of Firefox and WebKit. Both variants of an implementation use identical JavaScript. The harness targets the existing form with the stylesheet rules, checks all 1,000 controls have layout boxes and measures 12 input events per frame. See `test-results/browsers/form-grid.md` and its JSON companion. Run `node scripts/form-grid.mjs --verify` to recheck those samples without a browser.

Run `npm run bench:form-grid -- --windowed` to exercise the grid with offscreen rendering against the same unstyled control. These grid measurements exclude the inline layout. It checks computed content visibility where supported and writes `form-grid-windowed.md` and `form-grid-windowed.json` separately. Recheck these samples with `node scripts/form-grid.mjs --windowed --verify`.

The two experiments have different warmup schedules and sample orders. Compare results within each report. FPS here counts foreground animation callbacks in browser automation. Physical screens, mobile keyboards and input latency require separate device testing.
