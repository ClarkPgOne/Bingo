chrome.devtools.panels.create('BingoX', '', 'index.html', (panel) => {
  let frame
  function visible(shown) {
    if (!frame || frame.closed) return
    frame.bingoPanelVisible = shown
    frame.dispatchEvent(new frame.Event('bingo-visibility'))
  }
  panel.onShown.addListener((window) => {
    frame = window
    visible(true)
  })
  panel.onHidden.addListener(() => visible(false))
})
