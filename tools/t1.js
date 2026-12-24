const S=require('../core.js');
function race(cfg,seed,skill,laps,len){const w=S.makeWind(cfg,seed);const c=S.makeCourse(len||450,laps||1);const b=S.newBoat(0,-30,0);b.tgt=0;b.twa=1;let t=0;const log=[];
 while(!b.finished&&t<900){b.py=b.y;b.tgt=S.aiTarget(c,b,w,t,skill);S.stepBoat(b,w,t,.1,0);const h=S.checkMarks(c,b,t);if(h)log.push(h+'@'+t.toFixed(0));if(Math.abs(b.x)>2000)break;t+=.1;}
 return {t:b.finished,tacks:b.tackCount,log:log.join(' '),turned:(b.turned*180/Math.PI).toFixed(0)};}
console.log('steady 10kn skill1',race({twd:0,tws:10},1,1));
console.log('steady skill .3',race({twd:0,tws:10},1,.3));
console.log('shifts',race({twd:0,tws:10,shiftAmp:12,shiftPeriod:70},2,1));
console.log('gusts+shifts',race({twd:0,tws:10,shiftAmp:10,gusts:14},3,1,2));
console.log('tide',race({twd:0,tws:10,cur:{x:1.2,y:0}},3,1,1));
