import { canvas, gifFrames, type Asset } from './media'
export type QualityMetrics = { psnr: number; ssim: number; color: number; detail: number; flicker: number; loss: '较小' | '一定' | '明显' }
// Decode/composite every frame; compare identical frame indices and original delays.
export async function compareGif(source: Asset, output: Asset, canceled: () => boolean): Promise<QualityMetrics> {
  const a=gifFrames(source), b=gifFrames(output), count=source.frames
  const sample=new Set(Array.from({length:Math.min(12,count)},(_,i)=>Math.floor(i*(count-1)/Math.max(1,Math.min(12,count)-1))))
  const surface=canvas(64,64),ctx=surface.getContext('2d',{willReadFrequently:true})!;ctx.imageSmoothingEnabled=false
  const pixels=(image:CanvasImageSource)=>{ctx.clearRect(0,0,64,64);ctx.drawImage(image,0,0,64,64);return ctx.getImageData(0,0,64,64).data}
  let mse=0,color=0,detail=0,flicker=0,ssim=0,total=0,temporal=0;let previousA:Uint8ClampedArray|undefined,previousB:Uint8ClampedArray|undefined
  const delays=source.gif!.frames.filter(f=>'image'in f).map(f=>f.gce?.delay||1)
  for(let frame=0;frame<count;frame++){
    if(canceled())throw new Error('评估已取消。')
    const left=a.next(),right=b.next();if(left.done||right.done)throw new Error('动画帧不等价，无法比较。')
    if(sample.has(frame)){
      const x=pixels(left.value.composite),y=pixels(right.value.composite),weight=delays[frame]
      let error=0,absolute=0,edges=0,changes=0,meanA=0,meanB=0,varA=0,varB=0,cov=0
      const grayA:number[]=[],grayB:number[]=[]
      for(let p=0;p<4096;p++){
        const i=p*4;let ga=0,gb=0
        for(let c=0;c<4;c++){const va=c===3?x[i+c]:x[i+c]*x[i+3]/255,vb=c===3?y[i+c]:y[i+c]*y[i+3]/255;error+=(va-vb)**2;absolute+=Math.abs(va-vb);if(c<3){ga+=va/3;gb+=vb/3}}
        grayA.push(ga);grayB.push(gb);meanA+=ga;meanB+=gb
        if(p%64)edges+=Math.abs((ga-grayA[p-1])-(gb-grayB[p-1]))
        if(previousA&&previousB)for(let c=0;c<3;c++)changes+=Math.abs((x[i+c]-previousA[i+c])-(y[i+c]-previousB[i+c]))
      }
      meanA/=4096;meanB/=4096
      for(let p=0;p<4096;p++){varA+=(grayA[p]-meanA)**2/4096;varB+=(grayB[p]-meanB)**2/4096;cov+=(grayA[p]-meanA)*(grayB[p]-meanB)/4096}
      ssim+=((2*meanA*meanB+6.5025)*(2*cov+58.5225))/((meanA**2+meanB**2+6.5025)*(varA+varB+58.5225))*weight
      mse+=error/(4096*4)*weight;color+=absolute/(4096*4)*weight;detail+=edges/4032*weight
      if(previousA){flicker+=changes/(4096*3)*weight;temporal+=weight}
      previousA=x;previousB=y;total+=weight
    }
    if(frame%8===0)await new Promise<void>(resolve=>setTimeout(resolve,0))
  }
  const psnr=mse===0?99:10*Math.log10(65025/(mse/total)),structure=ssim/total,colour=color/total,edge=detail/total,flash=flicker/Math.max(1,temporal)
  const loss=psnr>=36&&structure>=.97&&colour<=4&&edge<=6&&flash<=6?'较小':psnr>=28&&structure>=.90&&colour<=10&&edge<=16&&flash<=16?'一定':'明显'
  return {psnr,ssim:structure,color:colour,detail:edge,flicker:flash,loss}
}
