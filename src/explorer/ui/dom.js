export const $=id=>document.getElementById(id);
export function showSettings(open){$('layers-panel').hidden=!open;$('layers-button').setAttribute('aria-expanded',String(open));}
// Shows a card, or the button that opens it up. On a phone the settings lie in its place, so they go.
export function reveal(part){part.hidden=false;if(part.offsetHeight===0)showSettings(false);}
