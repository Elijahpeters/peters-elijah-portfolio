'use strict';
// Keep chronological reading order. Follow the conversation only if the
// reader is already at the bottom or explicitly jumps back to the latest turn.
globalThis.followOhmspireChat = function followOhmspireChat(log, latest) {
  let following = true;
  const distance = () => log.scrollHeight - log.clientHeight - log.scrollTop;
  function refresh() {
    if (!log.clientHeight) { latest.hidden = true; return; }
    if (following) log.scrollTop = log.scrollHeight;
    latest.hidden = following || distance() <= 1;
  }
  function follow() { following = true; refresh(); }
  log.addEventListener('scroll', () => {
    if (!log.clientHeight) return;
    following = distance() <= 24;
    latest.hidden = following;
  }, {passive:true});
  latest.addEventListener('click', () => {
    // Move focus before hiding the button, without scrolling the whole page.
    log.focus({preventScroll:true});
    follow();
  });
  new MutationObserver(refresh).observe(log, {
    childList:true, subtree:true, characterData:true, attributes:true,
    attributeFilter:['hidden','open'],
  });
  if (typeof ResizeObserver === 'function') new ResizeObserver(refresh).observe(log);
  refresh();
  return follow;
};
