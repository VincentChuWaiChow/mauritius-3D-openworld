export const $=id=>document.getElementById(id);
export function showSettings(open){$('layers-panel').hidden=!open;$('layers-button').setAttribute('aria-expanded',String(open));}
// Shows a card from its start. On a phone the settings lie in its place, so they go.
export function reveal(card){card.hidden=false;if(getComputedStyle(card).position==='fixed')showSettings(false);card.scrollTop=0;}
