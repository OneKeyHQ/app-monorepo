# Chart interactions

The chart keeps market data, persisted preferences, and transient pointer state
under separate owners:

- `TradingViewNativeContainer` owns a single chart's data and preferences.
  `TradingViewNativePresentation` handles inline/fullscreen presentation while
  the data controller and native viewport remain alive.
- `useTradingViewNativeSettings` isolates indicator/chart settings by Market,
  Perps, or Swap namespace through the existing persisted atom transport.
- On iOS the native chart leaves the logical start edge
  (`BACK_SWIPE_EDGE_WIDTH`) to the swipe-back of the screen it renders on,
  whenever that screen has another one below it in its stack
  (`useBackSwipeEdgeWidth`): its pans, taps and axis gestures fail on a touch
  that starts there, so every host page swipes back from the edge without
  opting in. A page can reserve a wider edge through
  `HeaderScrollGestureContext`. Stack and tab roots, app-root overlays and the
  fullscreen chart, which renders on a page of its own outside that provider,
  keep the whole width. Before iOS 26 a screen only swipes back from the
  system edge, narrower than the reserved one, unless the page extends it
  (Market detail sets `fullScreenGestureEnabled` with a response distance).
- `multiChart` is the split view for several tokens (web, extension and
  desktop). `TradingViewNativeMultiChart` lays out a grid and tracks the
  selected panel: the host persists the layout, supplies the selected panel's
  source and renders each panel, normally as a `TradingViewNative`. A primary
  press anywhere in another panel selects it and asks the host to switch to its
  token; every chart keeps its place, token and mount, the previously selected
  panel goes on showing the token it showed, and a switch the host turns down
  returns the selection. The selection shows at once, before the saved layout
  or the host's source catch up, and is saved only once the host has followed,
  from the host's answer, so it also lands after the grid is unmounted; the
  host can show the token before its switch has landed. Until
  the saved layout has it, the grid keeps the tokens of the panels selected
  before and writes them all with every selection: a split runtime evaluates a
  write against the snapshot bg sent last, which can miss the selection before.
  For the same reason every write of the grid (a selection, a panel's token or
  indicators, the preset, sync options, sizes) carries the next `revision` and
  a `writeId` of its own, and starts from the layout the grid wrote last until
  the saved layout is that write or has a newer revision, so it cannot undo
  another write that has not come back yet; a newer layout another window
  saved meanwhile also has it. Another window can save the same revision
  without the write, e.g. when both wrote over one layout, so that one does
  not count.
  Grids of one `layoutKey`, e.g. one unmounted and the next mounted, share
  those writes, their selections and the switches they asked for: a late
  write of a grid that is gone, e.g. a selection the host answers then, builds
  on the writes still on their way and on those of a grid mounted since, a
  newer selection in either outdates the answer the other waits for, and a
  selection in either of a token the other asked for waits for that switch.
  Without a key it starts from the latest saved layout.
  A host whose saved layout other pages share, e.g. extension tabs with a
  source each, keeps the panel selected on its page beside that source
  (`selectedPanelId`, `onSelectedPanelIdChange`): the grid takes it from the
  saved layout once and moves it with the selections it saves, so a selection
  another page saves never puts this page's token in that page's panel.
  Without it the selection is the saved layout's. The panels the grid gives
  a default token are the ones that need one on this page, so also the panel
  another page selected, which stores none there; that fill leaves the saved
  selection as it is.
  Selecting the panel of the token the host already shows asks the host for it
  again while an earlier switch is on its way, which drops that switch. A
  selection of the token the host is switching to, which it may show before
  the switch lands, waits for that switch's answer instead; a switch the host
  has left for another token is turned down, so its token is asked for anew.
  A turned-down switch leaves the host on the source it showed before the
  switches on their way, also one asked for while another was still on its
  way, and the selection returns there.
  A newer selection does not always cut the switch before it short: a host
  can take a moment before a switch begins, e.g. to look a token up, or turn
  it down before it does. Each switch on its way therefore keeps the
  selection it decides. One that lands after a newer selection replaced its
  own is saved all the same, and the newer selection goes on from it: the
  token is that panel's, and the place a turned-down switch returns to. A
  selection the host turns down while the switch before it is still on its
  way, with the host on that switch's token or where it started from, goes
  back to the selection of that switch, which its answer then decides.
  Presses in overlays a panel rendered outside itself, e.g. a chart's menu, do
  not select. A token picked in a panel, e.g. from the picker Perps puts in
  each header, selects the panel with that token (`selectSource`): the host
  is asked for it once, that answer decides the selection like a press, and
  it drops a switch the press on the picker started. The host is asked also
  for the token it already shows, which it can show without what it takes to
  use it, e.g. a market another page holds.
  Enter or Space on a panel's focused chart canvas selects it the same way;
  on the panel's other controls these keys keep their own meaning. While a preset hides the selected panel the first panel
  shows the host's source in its place; the source still belongs to the hidden
  panel (`getTradingViewNativeMultiChartSourceOwnerPanelId`), so a selection
  made then saves it there and never over the first panel's own token. A
  selection whose panel the preset hides before the host has followed is
  saved all the same and returns with the preset. If the host turns the switch
  down for another token, e.g. from the host's picker while the first panel
  stands in for a hidden one, the selected panel takes it only if it was on
  screen when the host went there; a hidden one keeps its own token, and the
  new one belongs to the panel it belonged to before, also for a selection
  made before the answer comes. A host back on its own source returns the
  selection, and the selection returned to follows the host from then on. The
  grid shows one controls row above all
  panels, the selected panel's, through
  `TradingViewNativeMultiChartControlsContext`; the other charts render none,
  and the layout picker sits in that row. Every panel still shows its own
  interval, selected or not: the grid gives the host `intervalControl` to
  place, e.g. after the token's quote in a panel header, and the chart puts a
  compact interval picker there through the same context
  (`renderIntervalControl`). A pick there is the chart's own, as one in its
  controls row, so it moves every panel while the intervals are synced, and a
  press on it selects the panel like any press in it. A host that places none,
  e.g. for a single chart, shows none. The same context gives the selected
  chart one drawing tools column at the left of the grid (`drawingTools`).
  The chart keeps the properties of its selected drawing, its hints and its
  object panels on itself, and the column's menus reach over the panels. The
  grid keeps one collapse state for the column. Collapsing it widens every
  panel by its share of the column; a chart's price scale counts that share
  in, as a single chart counts its own tools in, so the candles it reveals
  never rescale the plot. A chart whose tools go off screen drops its tool,
  unfinished drawing and selected drawings, which nothing would show any more,
  and takes no drawing shortcuts until they are back. The first panel keeps the host's own
  interval and indicators wherever the selection is. Every extra panel is
  wrapped in
  `TradingViewNativeMultiChartPanelContext`, so a chart mounted inside keeps its
  own token, interval, indicator settings and pane heights; chart appearance
  stays shared with the namespace and drawings stay with the token. Presets are grids of cells (`1`, `2h`, `2v`,
  `3`, `4`); track sizes are saved per preset and a divider only spans the cells
  it separates. In a split a panel can fill the grid: the button in its chart's
  bottom right corner, where the price axis meets the time axis, or a double
  click on its plot maximizes it, selecting it as a press would, and the same
  again brings the split back. A double click counts only when both of its
  presses were on the plot: one on an axis, a drawing, an order or position
  line or its label (also one that takes no press, e.g. a PnL label or a
  pending order) or a pane's legend, or one whose first press drew, keeps its
  own meaning. Alt+Enter (Option+Enter) with focus in a panel's chart does the
  same from the keyboard; an editable field, e.g. a drawing's name, keeps the
  key. None of them toggles while a primary press in the chart or an order
  line gesture lasts, so a gesture under way, e.g. on an order's cancel
  control, ends on the geometry it started with. A chart without a price axis
  has no empty corner and offers
  the double click and the shortcut only, and a single chart has none of them.
  The maximized panel is a view of the grid, never
  saved: a reload, another preset or a selection that goes back elsewhere,
  e.g. from a switch the host turned down, ends it. The other panels stay
  mounted at their size behind it, unseen and taking no press, so the split
  comes back without a chart resizing; the dividers and the selection outline
  are gone meanwhile. iOS and Android resolve the `.native` pass-through and
  keep a single chart.
- The split view's layout picker also holds its sync options (`sync` in the
  saved layout): symbol, interval, crosshair, time and date range. All are
  off until the user turns them on. Every panel gets a
  `TradingViewNativeMultiChartSyncContext` with what it shares; a part that is
  off is null there, and the provider stays mounted, so changing an option
  never remounts a chart.
  - Symbol: the grid renders the selected panel's source, the host's, in
    every panel and sets `isSymbolSynced` on the panels. Only a picker, the
    host's or one in a panel, changes that source, and selecting another
    panel changes neither the host's source nor any saved token. A panel
    keeps its saved token for when the option is turned off; turning the
    option on saves the selected panel's, which it showed without storing,
    and a selection still on its way then keeps no older token for that
    panel to write back.
  - Interval: `multiChart/intervalSync` holds the shared interval. Turned on in
    a split view, the option syncs to the selected panel's chart, whose
    controls hold it: the grid reads that chart's interval at the press and
    saves it with the option as `intervalSyncStart`, and every page showing the
    layout starts from it when the option arrives, whichever panel it has
    selected by then. The page the option is turned on or off in does not wait
    for the saved layout: its panels follow the option at the press and its
    switch shows it, so a pick or a selection made before the layout is back
    meets charts that are synced as the switch shows. Until the saved layout
    has all the page wrote, the option is what the page asked for last, not
    what an earlier write of the page says on its way back, e.g. on and then
    off again. A write of the option that fails is taken back, so the next edit
    starts from the write before it, and the option is as that edit finds it:
    in an earlier write of the page still on its way, or in the saved layout,
    which another page may have changed meanwhile. Panels synced again that way
    start from the selected chart, as at a press, not from `intervalSyncStart`,
    which they may have left since. The panels also follow the saved layout
    once a write of another page is saved over the page's.
    A split view that opens with the option already on (preset change from one
    chart, page load) starts from the first panel instead, the one chart on
    screen until then. A pick in any panel changes the shared interval, and
    every other chart takes it through `useMultiChartIntervalSync`; a chart
    that cannot show the interval keeps its own, and selecting a panel never
    applies it again. The chart that made the pick is not told about it, so
    whatever came with the pick, such as a calendar jump, goes on undisturbed.
  - Crosshair: `multiChart/crosshairSync` carries one crosshair. A chart
    publishes the time and price under its own crosshair after each draw, and
    withdraws them when the pointer leaves, a drag starts or it unmounts. The
    other charts redraw in the same frame and resolve the time against their
    own candles in the scene, so the crosshair stays on that time through
    their data updates and viewport changes, and is left out while the time is
    out of view. A price is drawn only by charts of the same instrument and
    only inside their price range. The position lives in the channel, never
    in a chart's runtime state: a chart's own crosshair always wins, and
    trade-mark tooltips keep following the pointer only.
  - Time and date range: `multiChart/viewportSync` lets the charts follow the
    one the user moved last. Turned on in a split view, either option starts
    from the selected panel's chart, which the user may have just moved, e.g.
    to a picked date range: the grid starts the channel anew with that panel,
    whose chart leads as it joins, before any chart lines up with another
    one. A split view that opens with either option on (preset change, page
    load) starts from the first panel. The
    leading chart reports, after each draw, the times at the edges of its
    plot and where they sit (`utils/syncedViewport`). A time moves through
    its candle in step with the pixels, so the times change as smoothly as
    the chart pans or zooms; times taken from whole candles would jump by a
    candle whenever one crosses an edge and shake the charts of other
    intervals or candle widths. Past the newest candle the time is where that
    candle ends, and the room after it is kept as a share of the width. A
    following chart lines itself up before each of its own draws: the time
    at the right goes to the same place, and with date range on its zoom
    changes so the time at the left lands at the same place, within the zoom
    limits. A time still to come is where its newest candle ends, and a time
    inside a gap in its data is where the candle before the gap ends. A time
    it has not loaded goes to its nearest loaded candle, from where its
    history loads. The chart reports
    the times it follows with its visible range, so a newer page or a gap
    fill reaches them in one request, up to a full history request, instead
    of a few screens at a time: page by page, the chart would line up again
    with every page and seem to flicker. A following
    chart never reports back, so charts cannot move each other in circles.
    Panning, zooming, the navigation buttons and a picked date make a chart
    the leading one, but only when they move it in time: a drag that changes
    just its prices leaves the lead where it is. When the leading chart
    unmounts, as on an interval change, the first panel or else another one
    carries on, and the panel's next chart lines up with it.
- The candle under the chart's own crosshair is described as the chart
  settings say (`dataPanel`): in a floating window (`window`, the default),
  in the legend at the top (`top`) or not at all (`none`). The values are
  time, open, high, low, close, change, change %, amplitude and volume, or
  the close alone for a chart type that draws closes. The change rows go with
  the settings' price change option, and a zero volume of a stock feed, which
  sends zero for a bar it has no volume for, reads as not reported. The shared
  scene draws them, so the Skia and the browser renderer show the same on
  every platform and layout, and a chart that only follows another one's
  crosshair in a split view shows neither.
  - `window` (`utils/chartDataPanel`) sits under the legend rows in the top
    corner of the plot away from the crosshair: at the left while the
    crosshair is in the right half, at the right otherwise. A plot too small
    for it shows none. It says all the price row says about its candle, so it
    replaces that row where it fits, and the legend rows under the price row
    move up; the plot does not move. (A market detail chart shows its price
    row only for the candle under the crosshair anyway.)
    The native chart reports its crosshair (`onCrosshairVisibleChange`), and
    the mobile fullscreen button, which floats over a corner the window can
    reach, hides until the crosshair is gone. The window lies over the order
    lines, as a fill's tooltip does, so the browser chart takes no order press
    on what they cover (`overlayRects`): the pointer there moves the
    crosshair, and the window leaves the corner or the tooltip closes. The
    legend rows, the fill markers and the names of compared symbols lie over
    the lines and under their labels (`referenceLineCoverRects`): a line takes
    no press there, so a drag from one of them pans the chart, and a label
    still takes its own. A label that takes no press, e.g. a position's,
    covers the lines under it the same way. Drawings are drawn over all of
    it, so an order takes no press where a press would select one
    (`hasDrawingAt`: its lines, fills and labels, with the labels' text as the
    canvas measures it, and the handles of every selected drawing): the press
    selects or moves the drawing. The drawings take the canvas measure for
    their own presses too, so a press on a note's painted edge selects it. A
    line or fill at 0% is not painted and, as a background turned off, takes
    no press there. With drawings on, a press
    with Shift measures and is no order's either. Lines close together share
    their margins: a press there goes to the nearest line, and to none when
    two are as near, e.g. orders at one price, which keep their labels, or
    when the nearest takes no press, e.g. a pending order's or the latest
    price's.
  - `top` adds what the price row lacks (amplitude, volume, time) to that row
    while the crosshair is on a candle; the row wraps as it does for any
    width. A chart without the price row, e.g. a compact one, has no place
    for it and shows the window.
  - `none` leaves the price row out as the window does, so only the
    crosshair and its axis labels show while it is on a candle; the row comes
    back on the latest candle when the crosshair goes.
- On iOS and Android a crosshair stays after the long press that showed it,
  except on a hold-to-inspect chart (the market detail layout), where it goes
  with the finger. While it stays, a drag on the plot moves it and the chart
  does not pan; a tap dismisses it, also with tap-to-show on (the chart
  settings' `clickInteraction`, on by default in the apps), where the next
  tap shows it again; and it hides by itself after
  `TRADING_VIEW_NATIVE_CROSSHAIR_IDLE_HIDE_DELAY` without a touch on it.
  Pinching and dragging an axis still move the chart and hide it. Browser
  charts keep the crosshair under the pointer.
  - With the chart settings' `vibration` on (off by default; offered in the
    iPhone and Android apps, not on iPads), a touch that shows the crosshair
    ticks once, and so does each move onto another candle, at most every
    `TRADING_VIEW_NATIVE_CROSSHAIR_HAPTIC_MIN_INTERVAL`: iOS's selection
    feedback, Android's clock tick. Hiding it, panning and zooming do not
    vibrate, and nothing vibrates while the app's haptics setting is off.
- `layouts` keeps named chart layouts per Market and Perps namespace, as
  TradingView does: a page that manages them wraps its charts in
  `TradingViewNativeLayoutsProvider`, and every chart of that namespace
  inside shows the layouts menu in its desktop controls row (a split view
  shows the selected panel's). The menu saves (Cmd/Ctrl+S while its chart is
  on screen), turns autosave on or off, makes a copy, renames, creates a new
  layout, exports the chart's candles and indicator plots as CSV, lists the
  layouts opened last and opens the full list, where layouts are searched,
  sorted and deleted. Swap and iOS/Android pages show no menu.
  - The provider only shows the charts and remounts them on `revision`. Its
    flows (`TradingViewNativeLayoutsManager`) read and normalize every chart
    setting, as the charts do, so they load lazily beside the charts and stay
    out of the page's startup bundle; the menu appears once they have loaded.
    Pages import the provider from its own module: the `TradingViewNative`
    index is part of Swap's startup bundle.
  - The namespace's chart state is the open layout as it is now: chart
    settings, indicators, every interval and pane height of the namespace,
    the page's split view (`multiChart`) and its symbol (`onSourceChange`; a
    page without it, such as a Market detail page, keeps its own token and
    the symbol is no part of the layout's changes). Each layout keeps a
    snapshot of that state from its last save, beside a small list kept by
    `ServiceTradingViewNativeLayouts` in bg: a table row per layout and the
    open layout and autosave in a map store, never the frozen shared Jotai
    store. The namespace's layouts atom holds the list in memory and stays
    null until bg has read it; charts and the layout flows wait for it, and
    iOS/Android, which show no layouts menu, skip it. A page stores only the
    fields each step changed, so another web tab's older list cannot drop
    layouts. Each save reads, merges and writes back its rows and settings
    under a Web Lock, so tabs saving at once keep each other's fields.
    Web tabs and desktop windows run a background each, so the service
    shares the namespace's chart settings, indicators and split view between
    them over a BroadcastChannel: a change in one is taken by the others at
    once (the later of two changes wins in both), as extension pages share
    one background. Opening, copying, saving and autosave then work on one
    chart state in every tab, and the opener's unsaved-changes prompt covers
    every tab's edits. A tab reads those atoms back from storage before it
    starts sharing them. The layouts themselves are not sent whole, as two
    tabs changing different fields at once would drop one of them: after
    each save every tab, the saving one too, shows what is stored, with its
    own steps still on their way to storage on top, and a layout another tab
    opened opens there as well, also the one that is open there: its state
    was written back.
    A flow reads the chart state into a layout, or writes a layout's back,
    only in a turn. A Web Lock per namespace gives the turn to one page at a
    time, among the pages of a tab, web tabs, desktop windows and extension
    pages, and each turn starts from the layouts as stored (`loadLayouts`
    shows them again). A page that does not show the layout storage has open,
    e.g. while another tab's open is on its way to it, gets no turn, as its
    chart state can be either layout's; its flow ends there. Autosave, Save,
    a copy, turning autosave on and a delete are one turn each; opening or
    creating a layout leaves the open one, writes the new one's state and
    stores the open in one turn, so no page saves the chart state between
    those. The unsaved-changes prompt waits between two turns, and the second
    starts over: a layout another page opened meanwhile is not left, one it
    deleted is not opened, both before anything is saved or unsaved drawings
    are dropped, and the prompt's Save captures the chart as it is then. The
    host's symbol switch comes after the turn. Where Web Locks are missing
    turns can overlap; storage then still keeps a layout another tab opened
    when a delete of it arrives (and the page keeps its snapshot and
    drawings). The split view's grids take the layouts' revision as
    `layoutGeneration`, so a selection the host answers after another page
    replaced the split view is not saved into the new one. The bg service loads
    lazily, with the pages that use layouts; the layout flows load from the
    chart's chunk (`loadTradingViewNativeContainer`), so their chunk leaves
    out the chart modules; the layout dialogs and the CSV export load on the
    press that needs them.
    Drawings are no part of the snapshot:
    each layout keeps its own under storage keys of its own, per token, and
    the default layout, which the state saved before layouts existed became,
    keeps the keys drawings had then.
  - Opening a layout first leaves the open one: with autosave it is saved,
    without it the user saves, drops or keeps the unsaved changes. The page
    then takes its charts down, writes the opened layout's snapshot back as
    the chart state, swaps in its split view (dropping what the grids still
    had on their way, panel switches answered late included) and switches to
    its symbol, and moves the atom's `revision` on: every chart of the
    namespace, on any page, remounts on it and reads the layout's intervals,
    pane heights and drawings. The page is asked for the symbol even when it
    shows it, so a trade switch still on its way gives way. A new layout
    starts from the default chart with the symbol on screen; a copy takes the
    chart as it is, drawings and the symbol on screen included, and its
    original goes back to what it saved last.
  - A layout that has the default name follows the app language. The default
    layout stores no name, also after a rename to its default name, and the
    default name with a copy number, as a copy is suggested one, is stored
    without the word (`{default} (n)`) and shown with the app language's.
    Every other name is stored as typed. Default names older builds stored as
    shown are converted once per namespace, in a turn; two copies numbered
    alike in two languages then get numbers of their own.
  - A page's symbol becomes the open layout's once the page switches symbols
    while the layout is open, opens it on its symbol, or copies it. Until then
    the layout keeps the symbol saved last, also by another page since: on a
    page that mounts on another symbol, e.g. a second tab, on a page another
    page opened the layout for, and after a switch to the layout's symbol that
    failed. So no page writes its own symbol over a layout it did not pick it
    for.
  - Each page compares the chart with the open layout's last save as stored,
    read again whenever the layout's modified time moves. Without autosave a
    save by another page is the new baseline of the unsaved changes; with it
    a page saves on changes of its chart state only, never in reply to another
    page's save, so two pages never keep saving over each other.
  - Autosave saves the open layout a moment after the chart state changes.
    Without it the layout has unsaved changes while its state differs from
    its snapshot, apart from a chart saving the default interval it shows,
    or while its drawings were edited since the last save: the first write
    of a token's drawings keeps what they were (`setTradingViewNativeLayoutPolicy`
    tells the writes which layout is open), so dropping the changes can put
    them back. A layout keeps them in one stored entry for all its tokens.
    Every page adds to it, a save empties it and a drop takes out what it
    puts back, each under a Web Lock of that entry, so tabs editing different
    tokens at once keep each other's part and a save in one tab does not come
    back with another tab's edit. An edit's drawings are stored in that same
    change of the entry, so a save or drop in another tab never takes the
    entry of an edit still on its way. It is a lock of its own: a turn
    changes the entry itself and puts drawings back behind the writes that
    add to it, so under the turn's lock each would wait for the other. A
    drop puts a token's drawings back and then takes them out of the entry,
    in one step of that token's write queue and one change of the entry, so
    an edit made meanwhile, on the page or in another tab, is dropped with
    the rest or counts as a new change, and never keeps the dropped drawings
    as the saved ones. Edits and drops both take the token's write queue
    first and the entry's lock second, so the two cannot deadlock. Drawings
    storage turns down, e.g. on a full disk, stay in the entry, so the drop
    can be tried again. Once drawings are back the drop has done its work:
    an entry storage will not let go is logged and stays until the next drop
    or save. It only keeps the layout marked as changed, so a copy or an
    open that drops the changes still goes through. An entry storage cannot
    read is not an empty one: a drop then fails and can be tried again, and
    an edit leaves the entry as it is. An edit whose entry cannot be kept is
    stored all the same. A page logs each step that fails this way once.
- `drawings/model` and `drawings/geometry` are shared time/price calculations. The
  browser Canvas renderer and native Skia renderer consume the same geometry.
- `drawings/useChartDrawings` owns editing and selection. Browser
  pointer/keyboard events and native gestures are thin adapters. Pointer
  movement redraws previews without refreshing the React chart tree; completed
  edits update controls and history.
- `drawings/drawingDocument` owns a token's drawings, their undo history and
  serialization. Charts mounted with the same drawing key, such as one token in
  several split-view panels, join one live document: an edit, undo or failed
  save in one shows in all of them, while tool, selection, hide and lock stay
  per chart. A drag ends when another chart changes a drawing it is moving, so
  its release cannot undo that change. On web a key press goes to the chart
  under the pointer, otherwise to the focused one, so one shortcut never runs
  in two charts; a chart's tools column outside it, as in a split view,
  counts as part of the chart, and a chart whose tools are off screen takes
  none. A tool menu takes arrow keys only while focus is in its own
  toolbar and closes when focus moves to another toolbar.
- `indicatorPanes` owns the order and preferred heights of the indicator panes.
  They are kept per namespace and per split-view panel, not per token, so they
  survive a token switch like the indicator settings they arrange. Web/desktop
  resize handles use the same layout calculation as the rendered panes, legends,
  and price-axis hit tests. The boundary under the price chart resizes the whole
  stack and every pane keeps its share; any other boundary trades height between
  its two panes; a double click restores the defaults. Saved heights record the
  chart height they were set at and scale with it, so they hold their share in a
  smaller chart such as a split-view panel. A stack with less room than its
  panes prefer, e.g. after panes are added beside one dragged over the whole
  stack, shrinks them by their shares, but a pane stops at the minimum height
  and the taller ones give up the rest, so every boundary stays draggable. The
  boundary under the price chart shrinks the stack the same way, until every
  pane is at the minimum. Only a chart too short for every minimum splits the
  stack equally and locks the boundaries. A drag that leaves its boundary where
  it started, e.g. one held by a minimum height, saves nothing: the heights on
  show can differ from the saved ones, such as a height taller than the stack.
  A drag undoes only a preview of its own: one that resizes nothing leaves
  alone what something else changed meanwhile, e.g. a reset from a second
  pointer. A drag saves the heights the chart shows for it, so a pane dragged
  past the tallest a pane is shown at is saved at that height. Saved heights
  are shares of the chart: rebasing them for another chart height does not
  hold them to the limits a pane is shown at. The layout applies those, and a
  hidden pane keeps its share through a resize in a smaller chart. Native
  charts do not expose pane-height drag handles.
- Indicator Y axes pin their visible ranges independently by instance ID. Web
  pointer handlers and native gestures use the main axis scaling calculation;
  double-click/tap clears only the target pane's manual range. These transient
  ranges override render metadata without changing settings or copying series.
  Each axis has independent A/L controls. Resetting Auto preserves its scale mode;
  logarithmic plots, ticks, and crosshair values share the main axis projection
  and require a positive range.
- `chartLocalStorage` serializes writes by key and waits for pending writes before
  restoring a chart. Completed queue entries are removed. Existing drawing keys
  remain compatible with drawings saved before the shared/native implementation.

## Runtime ownership

Web/desktop use one JavaScript runtime for app main and background code. Browser
event listeners and resize observers belong to the mounted chart and are removed
on unmount.

On iOS/Android, main and bg initialize independently and have separate JavaScript
heaps. The drawing controller, live drawing documents, local write queue,
indicator-pane preferences, and saved layout snapshots and drawing backups
belong to main; the layout list belongs to bg (unused on iOS/Android). Native storage may share its underlying resource across runtimes;
the queue is not a cross-runtime lock. These chart-local keys have no bg writer.
Persisted settings atoms use the existing main/bg transport rather than sharing JS
objects. Native gestures and Skia use a separate worklet runtime with serialized
render snapshots; the worklet never opens storage. Skia drawing paths, paints,
and dash effects are released after each render.

## Verification

Cover persistence ordering/failure, restored editing, hidden/locked objects,
freehand previews, resized pane geometry, namespace-specific settings, fullscreen
ownership, split-view panel state (token, interval, indicators, sizes,
selection) across preset changes and reloads, selecting a panel without a chart
remount, maximizing every panel and back by its corner button and by a double
click anywhere on its plot, drawing in every split-view panel with live sync
between panels showing one token, opening, creating, copying, renaming and
deleting layouts with and without autosave (unsaved changes kept, saved and
dropped, drawings included, a split view and symbol switch on Perps), every
sync option on and off across a
reload (symbol and interval changed from the first and from another panel; the
crosshair between panels of different tokens and intervals, with its price
line for the same token only; panning and zooming one chart with time and with
date range synced, between different intervals), and unmount cleanup. UI acceptance must include actual candle pixels,
editing a restored object, and restarting the page/app.
Verify pane resizing on web/desktop; native pane heights must stay unchanged when
dragging pane boundaries. For native, distinguish process memory
(main + bg + worklets + native resources)
from each JS heap, and
record both UI FPS and JS FPS. Development simulator measurements do not replace
release-device profiling.
