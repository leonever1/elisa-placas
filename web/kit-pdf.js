// PDFs are produced from the reviewed text and the original images, without another model call.
const KitPDF=(()=>{
  const mm=72/25.4;
  let loading;
  async function load(){
    if(window.PDFLib)return window.PDFLib;
    if(!loading)loading=new Promise((ok,fail)=>{
      const script=document.createElement('script');script.src='/kit-pdf-lib.js';
      script.onload=()=>ok(window.PDFLib);script.onerror=()=>{loading=null;fail(Error('No se pudo cargar el generador de PDF.'));};document.head.append(script);
    });
    return loading;
  }
  async function imageFrom(file){
    const url=URL.createObjectURL(file),img=new Image();
    try{img.src=url;await img.decode();return img;}finally{URL.revokeObjectURL(url);}
  }
  async function canvasBlob(canvas,type='image/png',quality){const b=await new Promise(r=>canvas.toBlob(r,type,quality));if(!b)throw Error('No se pudo preparar la imagen.');return b;}
  async function original(files){
    const lib=await load(),pdf=await lib.PDFDocument.create();
    pdf.setTitle('Inserto original');pdf.setSubject('Facsímil de las páginas en el orden revisado');
    for(const file of files){
      const img=await imageFrom(file);
      let photo;
      // Store a visually faithful rendering including the orientation of the uploaded photograph.
      if(file.type==='image/png')photo=await pdf.embedPng(await file.arrayBuffer());
      else if(file.type==='image/jpeg'&&!(await jpegOriented(file)))photo=await pdf.embedJpg(await file.arrayBuffer());
      else{
        const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
        canvas.getContext('2d').drawImage(img,0,0);photo=await pdf.embedPng(await (await canvasBlob(canvas)).arrayBuffer());
      }
      const ratio=595.276/Math.min(photo.width,photo.height),w=photo.width*ratio,h=photo.height*ratio;
      pdf.addPage([w,h]).drawImage(photo,{x:0,y:0,width:w,height:h});
    }
    return new Blob([await pdf.save()],{type:'application/pdf'});
  }
  async function jpegOriented(file){
    const b=new Uint8Array(await file.slice(0,65536).arrayBuffer());
    // EXIF-bearing JPEGs are drawn through the browser to honor all rotations and mirrors.
    for(let i=0;i+6<b.length;i++)if(b[i]===69&&b[i+1]===120&&b[i+2]===105&&b[i+3]===102&&b[i+4]===0&&b[i+5]===0)return true;
    return false;
  }
  async function textDocument(record,kind){
    const lib=await load(),pdf=await lib.PDFDocument.create();
    const flow=kind==='flow',translated=kind==='spanish',title=flow?'Flujograma del ensayo':translated?'Inserto en español':'Transcripción del inserto';
    pdf.setTitle(title+' · '+record.profile.kit);
    const regular=await pdf.embedFont(lib.StandardFonts.Helvetica),bold=await pdf.embedFont(lib.StandardFonts.HelveticaBold);
    const [W,H]=flow?[148*mm,210*mm]:[210*mm,297*mm],m=flow?10*mm:15*mm,inner=W-2*m;
    const ink=lib.rgb(.08,.19,.21),teal=lib.rgb(.04,.32,.31),light=lib.rgb(.92,.96,.95);
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    const linesize=flow?9.4:10.3,leading=linesize*1.39,bottom=m+13;
    let page,y,section='';
    function vector(s,f){try{f.encodeText(s);return true;}catch{return false;}}
    function measure(s,size,font){
      if(vector(s,font))return font.widthOfTextAtSize(s,size);
      ctx.font=(font===bold?'bold ':'')+size+'px Arial, sans-serif';return ctx.measureText(s).width;
    }
    async function draw(s,x,base,size=linesize,font=regular,color=ink){
      if(!s)return;
      if(vector(s,font)){page.drawText(s,{x,y:base,size,font,color});return;}
      const w=Math.max(1,Math.ceil(measure(s,size,font))),h=Math.ceil(size*1.55),c=document.createElement('canvas');c.width=w*3+3;c.height=h*3;
      const d=c.getContext('2d');d.scale(3,3);d.font=(font===bold?'bold ':'')+size+'px Arial, sans-serif';d.fillStyle='#163436';d.fillText(s,0,size*1.12);
      const img=await pdf.embedPng(c.toDataURL('image/png'));page.drawImage(img,{x,y:base+size*1.12-h,width:c.width/3,height:h});
    }
    function wrap(text,width,size=linesize,font=regular){
      const out=[];
      for(const original of text.replace(/\r\n?/g,'\n').replace(/\t/g,'    ').split('\n')){
        let line='';
        for(const token of original.match(/\S+|\s+/gu)||[]){
          if(line&&measure(line+token,size,font)>width){out.push(line.trimEnd());line='';}
          if(!line&&!token.trim())continue;
          for(const ch of token){
            if(line&&measure(line+ch,size,font)>width){out.push(line);line='';}
            line+=ch;
          }
        }
        out.push(line.trimEnd());
      }return out;
    }
    async function newPage(){
      page=pdf.addPage([W,H]);y=H-m;
      page.drawRectangle({x:m,y:y-2,width:inner,height:2,color:teal});y-=19;
      await draw(title,m,y,flow?13.5:15,bold,teal);y-=15;
      const sub=[record.profile.kit,record.profile.ref,record.profile.lot&&'Lote '+record.profile.lot].filter(Boolean).join(' · ');
      for(const l of wrap(sub,inner,9,bold)){await draw(l,m,y,9,bold);y-=12;}
      if(section){await draw(section,m,y,8,regular);y-=11;}
      y-=5;await draw('Placas ELISA  ·  '+pdf.getPageCount(),m,m+3.5,7.5,regular,teal);
    }
    if(flow){
      await newPage();
      for(const [i,step] of record.flow.entries()){
        const heading=wrap((i+1)+'. '+step.title+'  ·  p. '+step.page,inner-18,10.3,bold);
        const body=wrap(step.body,inner-18);
        const lines=[...heading.map(s=>({s,head:true})),...body.map(s=>({s,head:false}))];
        let pos=0;
        while(pos<lines.length){
          if(y-bottom<Math.min(lines.length-pos,3)*leading+18)await newPage();
          const n=Math.min(lines.length-pos,Math.max(1,Math.floor((y-bottom-12)/leading))),height=n*leading+10;
          page.drawRectangle({x:m+.5,y:y-height,width:inner-1,height,color:light});
          page.drawRectangle({x:m+.5,y:y-height,width:2,height,color:teal});
          let base=y-leading;
          for(const l of lines.slice(pos,pos+n)){await draw(l.s,m+8,base,l.head?10.3:linesize,l.head?bold:regular,l.head?teal:ink);base-=leading;}
          pos+=n;y-=height;
          if(i+1<record.flow.length&&pos===lines.length&&y-bottom>17){
            const x=W/2,low=y-7;const seg=(x1,y1,x2,y2)=>page.drawLine({start:{x:x1,y:y1},end:{x:x2,y:y2},thickness:1,color:teal});
            seg(x,y,x,low);seg(x-2.5,low+2.5,x,low);seg(x+2.5,low+2.5,x,low);
          }
          y-=10;
        }
      }
    }else{
      for(const [i,pg] of record.pages.entries()){
        section='Página '+(i+1)+' del inserto';await newPage();
        for(const l of wrap(translated?(pg.spanish||pg.original):pg.original,inner)){
          if(y-leading<bottom)await newPage();
          await draw(l,m,y);y-=leading;
        }
      }
    }
    return new Blob([await pdf.save()],{type:'application/pdf'});
  }
  return {original,textDocument,imageFrom,canvasBlob};
})();
