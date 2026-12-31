// cspell:ignore cmdk
// The account picker (kit's DesktopAccountPicker): what its classes cannot say.
export const ACCOUNT_CSS = `
/* The app's own rows of a menu, which are read there and never seen. */
.ws-pick-source { position: fixed; left: 0; top: 0; width: 240px; visibility: hidden; pointer-events: none; }
/* As the sidebar's own list: the end fades while there is more below, and a row in hand stays clear of it. */
.ws-pick-more {
  scroll-padding-bottom: 32px; animation: ws-down linear both; animation-timeline: scroll(self); animation-range: calc(100% - 32px) 100%;
  mask: linear-gradient(to top, rgb(0 0 0 / calc(1 - var(--ws-down))), rgb(0 0 0 / calc(1 - 0.92 * var(--ws-down))) 6px, rgb(0 0 0 / calc(1 - 0.74 * var(--ws-down))) 12px, rgb(0 0 0 / calc(1 - 0.5 * var(--ws-down))) 17px, rgb(0 0 0 / calc(1 - 0.27 * var(--ws-down))) 23px, rgb(0 0 0 / calc(1 - 0.08 * var(--ws-down))) 28px, #000 32px);
}
/* What is chosen, a wallet on the left and the account in use on the right, is said by a fill alone, as in the sidebar. What is
   only in hand has a lighter one, so the two are not taken for each other. */
@media (hover: hover) and (pointer: fine) { .ws-pick-off:hover { background: var(--ws-hover); } }
.ws-pick-off[data-asks], .ws-pick [cmdk-item]:is([data-selected="true"], [data-asks]) { background: var(--ws-hover); }
.ws-pick-on, .ws-pick [cmdk-item][aria-current="true"] { background: var(--ws-selected); }
/* Looking for another one, the one in use is a row like the rest: the only fill is where Enter goes. */
.ws-pick [data-finds] [cmdk-item][aria-current="true"]:not([data-selected="true"], [data-asks]) { background: transparent; }
.ws-pick [data-finds] [cmdk-item]:is([data-selected="true"], [data-asks]) { background: var(--ws-hover); }
/* The rows are 2 apart, as in the sidebar, and what is between two of them is theirs, so nothing goes out on the way. */
.ws-pick :is([data-wallet], [cmdk-item])::before { content: ""; position: absolute; inset: -1px 0; }
/* Two in one: pointed at, both are there. */
@media (hover: hover) and (pointer: fine) { .ws-pick-split:hover { background: var(--ws-hover); } }
/* What is done with an account, or with a wallet by its name above them, comes with the pointer on it, or with the arrows: only
   being the one Enter picks, as when the list comes up, moves no amount out of its line. */
.ws-pick .ws-pick-do { display: none; }
.ws-pick:not([data-keys]) [cmdk-item]:hover .ws-pick-do, .ws-pick[data-keys] [cmdk-item][data-selected="true"] .ws-pick-do, .ws-pick .ws-pick-do[aria-expanded="true"] { display: inline-flex; }
/* By the arrows, where they are, in either column: what is chosen is filled there or not, so the fill cannot say it. */
.ws-pick[data-keys] [cmdk-item][data-selected="true"], .ws-pick[data-keys][data-side="wallets"] [data-wallet][aria-selected="true"] { outline: 2px solid var(--focusRing); outline-offset: -2px; }
/* The search and the wallets, a step behind the accounts: greyer where that is white, and darker where it is dark. */
.ws-pick-back { background: var(--ws-behind); }
/* Lighter than the edge around it all: these only part what is in it. */
.ws-pick .ws-pick-line { border-color: var(--ws-inner-line); }
[data-purpose] .ws-favicon:not([hidden]) { width: 24px; height: 24px; border-radius: var(--ws-radius-picture); }
/* What the field is for is said nowhere else, so it has to be readable. */
.ws-pick input::placeholder { color: var(--textSubdued); opacity: 1; }
/* A wallet's name goes out under what can be done with it: its menu, or that and adding to it. What is said after the name does
   not, and stands clear of them. */
[data-wallet]:is(:hover, [data-asks], [aria-selected="true"]) .ws-pick-tail { mask: linear-gradient(to left, transparent 29px, #000 45px); }
[data-wallet]:is(:hover, [data-asks], [aria-selected="true"]):has([data-adds-wallet]) .ws-pick-tail { mask: linear-gradient(to left, transparent 55px, #000 71px); }
[data-wallet]:is(:hover, [data-asks], [aria-selected="true"]):has([data-adds-wallet]) .ws-pick-marked { padding-right: 56px; }
.ws-pick-caution { color: var(--textCaution); }
/* How a wallet is, in the colors of what is said of it over its accounts; what kind it is, as dark as the small text. */
.ws-pick-sign > svg { color: inherit !important; }
.ws-pick-kind { color: var(--textSubdued) !important; }
.ws-pick-sign { color: var(--textSuccess); }
.ws-pick-sign[data-tone="care"] { color: var(--textCaution); }
.ws-pick-sign[data-tone="bad"] { color: var(--textCritical); }
/* The one being dragged: over the others, with the shadow of what is carried. */
.ws-pick [data-lifted] { position: relative; z-index: 1; background: var(--ws-page); box-shadow: var(--ws-ring), var(--ws-shadow-lg); }
`;
