'use strict';
/* 첫 화면이 그려지기 전에 테마(라이트/다크)를 적용해 깜빡임을 없앤다. 값: 'light' | 'dark' | 없음(시스템 따름) */
try { const t = localStorage.getItem('life.theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch (e) { /* 저장소를 못 쓰면 시스템 설정을 따른다 */ }
