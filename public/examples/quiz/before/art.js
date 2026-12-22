// Original, self-contained illustrations for the OpenDesign-inspired game screens.
function hanpanArt(mode) {
  const base='<ellipse cx="180" cy="197" rx="119" ry="10" fill="#a87975" opacity=".20"/>';
  if(mode==='water'){
    const fills=[['#c45147','#e3aa54','#c45147'],['#2776a5','#c45147','#2776a5'],['#398566','#2776a5','#398566']];
    const glyph=(c,x,y)=>c==='#c45147'?'<circle cx="'+x+'" cy="'+y+'" r="5" fill="white"/>':
      c==='#2776a5'?'<path d="M'+x+' '+(y-6)+'l6 11h-12z" fill="white"/>':
      c==='#398566'?'<rect x="'+(x-5)+'" y="'+(y-5)+'" width="10" height="10" rx="1" fill="white"/>':
      '<path d="M'+x+' '+(y-6)+'l6 6-6 6-6-6z" fill="white"/>';
    const shape='M20 12h30v22c0 7 12 10 12 22v70c0 9-6 15-15 15H23c-9 0-15-6-15-15V56c0-12 12-15 12-22z';
    const bottles=fills.map((layers,i)=>{
      const x=72+i*75,y=[43,29,46][i],id='hanpan-vessel-'+i;
      return '<g transform="translate('+x+' '+y+')">'+
        '<defs><clipPath id="'+id+'"><path d="'+shape+'"/></clipPath></defs>'+
        '<path d="'+shape+'" fill="#fffaf5"/>'+
        '<g clip-path="url(#'+id+')">'+layers.map((c,j)=>'<rect x="8" y="'+(106-j*28)+'" width="54" height="29" fill="'+c+'"/>'+glyph(c,35,120-j*28)).join('')+
        '<path d="M15 52v72" stroke="white" stroke-width="3" opacity=".42" stroke-linecap="round"/></g>'+
        '<path d="'+shape+'" fill="none" stroke="#24463e" stroke-width="2.6" stroke-linejoin="round"/>'+
        '<rect x="17" y="8" width="36" height="8" rx="3" fill="#fffaf5" stroke="#24463e" stroke-width="2.6"/>'+
      '</g>';
    }).join('');
    return '<svg viewBox="0 0 360 225" aria-hidden="true" focusable="false">'+
      '<circle cx="180" cy="106" r="88" fill="#f8e8e4"/>'+base+bottles+
      '<path d="M51 80v12m-6-6h12M309 122v10m-5-5h10" stroke="#a66b59" stroke-width="2.5" stroke-linecap="round"/></svg>';
  }
  if(mode==='match'){
    return '<svg viewBox="0 0 360 225" aria-hidden="true" focusable="false">'+
      '<circle cx="180" cy="106" r="88" fill="#e9f6df"/>'+base+
      '<g transform="translate(91 42) rotate(-9 42 55)"><rect x="0" y="0" width="83" height="119" rx="17" fill="#fffaf3" stroke="#24463e" stroke-width="3"/><circle cx="41" cy="58" r="22" fill="#c45147"/><circle cx="41" cy="58" r="8" fill="#fffaf3"/></g>'+
      '<g transform="translate(184 52) rotate(9 42 55)"><rect x="0" y="0" width="83" height="119" rx="17" fill="#fffaf3" stroke="#24463e" stroke-width="3"/><circle cx="41" cy="58" r="22" fill="#c45147"/><circle cx="41" cy="58" r="8" fill="#fffaf3"/></g></svg>';
  }
  return '<svg viewBox="0 0 360 225" aria-hidden="true" focusable="false">'+
    '<circle cx="180" cy="106" r="88" fill="#fff1ce"/>'+base+
    '<g stroke="#24463e" stroke-width="3" stroke-linejoin="round">'+
    '<rect x="71" y="81" width="67" height="82" rx="15" fill="#fffaf3"/><circle cx="104" cy="121" r="16" fill="#c45147"/>'+
    '<rect x="147" y="50" width="67" height="113" rx="15" fill="#fffaf3"/><path d="M180 86l19 33h-38z" fill="#2776a5"/>'+
    '<rect x="223" y="70" width="67" height="93" rx="15" fill="#fffaf3"/><rect x="240" y="103" width="33" height="33" rx="4" fill="#398566"/></g></svg>';
}

function hanpanBottle(bottle,capacity,index) {
  const id='onbit-play-clip-'+index;
  const shape='M21 8h22v18c0 9 12 12 12 22v87q0 12-12 12H21q-12 0-12-12V48c0-10 12-13 12-22z';
  const glyph=(n,x,y)=>[
    '<circle cx="'+x+'" cy="'+y+'" r="6" fill="white"/>',
    '<path d="M'+x+' '+(y-7)+'l7 13h-14z" fill="white"/>',
    '<rect x="'+(x-6)+'" y="'+(y-6)+'" width="12" height="12" rx="1" fill="white"/>',
    '<path d="M'+x+' '+(y-8)+'l8 8-8 8-8-8z" fill="white"/>'
  ][n];
  const height=93/capacity;
  const layers=bottle.map((c,j)=>{
    const y=145-(j+1)*height;
    return '<rect x="9" y="'+y+'" width="46" height="'+(height+1)+'" fill="'+Hanpan.colors[c]+'"/>'+glyph(c,32,y+height/2);
  }).join('');
  return '<svg class="bottle-figure" viewBox="0 0 64 154" aria-hidden="true" focusable="false">'+
    '<defs><clipPath id="'+id+'"><path d="'+shape+'"/></clipPath></defs>'+
    '<path d="'+shape+'" fill="#fffdf6"/><g clip-path="url(#'+id+')">'+layers+
    '<path d="M15 49v82" stroke="white" stroke-width="2.5" opacity=".42" stroke-linecap="round"/></g>'+
    '<path d="'+shape+'" fill="none" stroke="#45675a" stroke-width="2.6" stroke-linejoin="round"/>'+
    '<rect x="18" y="4" width="28" height="7" rx="3" fill="#fffdf6" stroke="#45675a" stroke-width="2.6"/></svg>';
}
