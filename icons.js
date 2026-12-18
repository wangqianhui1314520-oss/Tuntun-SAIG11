// Original line icons for food, wayfinding and the local demonstration.
const shapes={
 user:'M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2M8 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
 chat:'M4 18a4 4 0 0 1-2-3.5V7a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4h-6l-6 4v-4ZM7 9h10M7 13h6',
 tune:'M3 6h5m4 0h9M3 18h9m4 0h5M8 6a2 2 0 1 0 4 0 2 2 0 0 0-4 0M12 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
 sun:'M12 2v2M2 12h2m16 0h2M12 20v2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0',
 rain:'M6 16a4 4 0 0 1 0-8 6 6 0 1 1 12 0 4 4 0 0 1 0 8M10 15l-2 5m7-5-2 5',
 wind:'M3 7h10a2 2 0 1 0-2-2M3 12h16a2 2 0 1 0-2-2M3 17h12a2 2 0 1 1-2 2',
 mic:'M9 6a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0ZM5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-3 0h6',
 speaker:'M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
 stop:'M6 6h12v12H6Z',
 book:'M3 5c3-1 6-1 9 1 3-2 6-2 9-1v15c-3-1-6-1-9 1-3-2-6-2-9-1ZM12 6v15',
 timer:'M9 2h6m-3 0v3m7 0 1 1M12 9v4l3 2M4 13a8 8 0 1 0 16 0 8 8 0 0 0-16 0',
 reset:'M4 4v6h6M4.2 10a8 8 0 1 1 .9 6',
 pin:'M20 10q0 5-8 12-8-7-8-12a8 8 0 1 1 16 0ZM9 10a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
 arrow:'M4 12h16m-7-7 7 7-7 7',
 right:'M9 5l7 7-7 7',
 plus:'M12 5v14M5 12h14',
 close:'m6 6 12 12M18 6 6 18',
 done:'m5 12 5 5L20 6',
 shield:'M12 2 3.5 5v7c0 4.2 3.2 7.2 8.5 10 5.3-2.8 8.5-5.8 8.5-10V5ZM8 12l3 3 5-6',
 down:'M12 3v12M7 10l5 5 5-5M4 16v4h16v-4',
 coin:'M2.5 12a9.5 9.5 0 1 0 19 0 9.5 9.5 0 0 0-19 0ZM12 6l1.85 4.15L18 12l-4.15 1.85L12 18l-1.85-4.15L6 12l4.15-1.85Z',
 bowl:'M3 11h18a9 9 0 0 1-18 0Zm5 9h8M8 7q-2-2 0-4m4 4q-2-2 0-4m4 4q-2-2 0-4',
 friends:'M3 20v-2q0-5 6-5t6 5v2M5.5 7.5a3.5 3.5 0 1 0 7 0 3.5 3.5 0 0 0-7 0M16 5a3 3 0 0 1 0 6m1.5 3q4 1 4 5',
 spark:'M10 3q0 8 8 9-8 1-8 9-1-8-8-9 7-1 8-9Zm9-1v6m-3-3h6m-3 12v5m-2.5-2.5h5',
 send:'M3 4l18 8-18 8 3-8Zm3 8h15',
 route:'M8 17H6a3 3 0 1 1 0-6h11a3 3 0 0 0 0-6h-2M9 17a3 3 0 1 0 6 0 3 3 0 0 0-6 0ZM9 5a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0',
 help:'M2.5 12a9.5 9.5 0 1 0 19 0 9.5 9.5 0 0 0-19 0ZM9 9a3 3 0 1 1 5 2q-2 1-2 3m0 3v.1',
 receipt:'M5 3h14v18l-3-2-4 2-4-2-3 2ZM9 8h6m-6 5h4'
};
export const icon=(name,n=18)=>'<svg aria-hidden="true" width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="'+shapes[name]+'"/></svg>';
export function mount(){document.querySelectorAll('[data-icon]').forEach(node=>{node.innerHTML=icon(node.dataset.icon)})}
