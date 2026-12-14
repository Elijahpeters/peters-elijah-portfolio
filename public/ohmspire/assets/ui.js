'use strict';
const root=document.documentElement, themeMenu=document.querySelector('.themes'), themeBtn=themeMenu.querySelector('summary'), nav=document.querySelector('#primary'), navBtn=document.querySelector('.hamb');
const storeKey='ohmspire-theme';
function readTheme(){try{return localStorage.getItem(storeKey)}catch{return null}}
const values=['system','light','dark'];
function setTheme(preference){const value=values.includes(preference)?preference:'system';if(value==='system')delete root.dataset.theme;else root.dataset.theme=value;
  themeBtn.setAttribute('aria-label','Choose color theme (current: '+value+')');
  document.querySelectorAll('input[name=theme]').forEach(i=>{i.checked=i.value===value;});
}
setTheme(readTheme());
window.addEventListener('pageshow',()=>{const saved=readTheme();if(saved!==null)setTheme(saved);});
window.addEventListener('storage',e=>{if(e.key===storeKey||e.key===null)setTheme(readTheme());});
for(const i of document.querySelectorAll('input[name=theme]'))i.addEventListener('change',e=>{
  const value=e.target.value;setTheme(value);try{localStorage.setItem(storeKey,value)}catch{};
});
function closeNav(focus){delete nav.dataset.open;navBtn.setAttribute('aria-expanded','false');if(focus)navBtn.focus();}
function closeTheme(focus){themeMenu.open=false;if(focus)themeBtn.focus();}
navBtn.addEventListener('click',e=>{if(nav.hasAttribute('data-open'))closeNav(false);else{closeTheme(false);nav.dataset.open='';navBtn.setAttribute('aria-expanded','true');if(e.detail===0)nav.querySelector('.mobile-links a').focus();}});
themeMenu.addEventListener('toggle',()=>{if(themeMenu.open)closeNav(false)});
document.addEventListener('click',e=>{if(!themeMenu.contains(e.target))closeTheme(false);if(!nav.contains(e.target)&&!navBtn.contains(e.target))closeNav(false)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(themeMenu.open)closeTheme(true);else if(nav.hasAttribute('data-open'))closeNav(true);}});
matchMedia('(min-width:741px)').addEventListener('change',e=>{if(e.matches)closeNav(false);});
