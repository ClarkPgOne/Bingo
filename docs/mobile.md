# Mobile touch checks

Run `npm run test:touch` from the workspace root with Playwright's Chromium and WebKit installed. The command builds the playground, starts a loopback Vite preview and runs both engines in sequence. An installed Google Chrome on macOS can serve as the Chromium fallback. Each engine prints its version when its checks pass.

To test a running local playground without rebuilding, pass its base URL directly to the script.

```sh
BINGO_TEST_URL=http://127.0.0.1:5173 node scripts/touch-smoke.mjs
```

The script accepts HTTP or HTTPS on `localhost`, `127.0.0.1` or `[::1]`. It opens the examples route, blocks cross-origin page requests and leaves a supplied server running.

## Coverage

The test enables mobile viewport handling and touch input in fresh browser contexts. It uses Playwright's Pixel 5 and iPhone 13 user agents with the same viewport sizes and device scale factor of 2. It checks for touch events on buttons and inputs and fails on page errors, console errors or horizontal overflow in the tested layouts.

| Viewport in CSS pixels | Interaction                                                                                     | Expected result                                                                                            |
| ---------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 390 × 844              | Clear the name, tap the field and type `Ada`. Open Cart and replace Notebook quantity with `2`. | The greeting updates while focus stays in the field. The total changes from $23 to $32 with free shipping. |
| 844 × 390              | Resize the same page to landscape, reverse the cart and add a pencil.                           | The original notebook input moves to the second row with quantity 2. The new total is $34.                 |
| 320 × 740              | Remove the reordered notebook, ink pen and pencil, then reset.                                  | Totals fall to $13, $5 and $0. Reverse disables for one item. Reset restores $23 and quantity 1.           |

## Physical validation

These results describe desktop browser emulation. Playwright sends touch taps and keyboard events. The viewport change exercises responsive layout. It does not reproduce a physical rotation, software keyboard, IME composition, browser chrome, safe areas or a device's CPU, memory and display timing.

Before reporting device support, repeat the flows on real Android Chrome and iOS Safari. Check numeric keyboard entry, paste and composition, rotation with the keyboard open, scrolling to the focused field and reachability of the remove buttons. Record the device model, OS, browser version and any failures separately. This script produces no physical-device performance, memory or FPS measurements.
