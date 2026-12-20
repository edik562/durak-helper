
/* Durak Helper PRO — strategic engine v2.1.0
 * Classic 1v1 podkidnoy durak, 36 cards.
 */
(function (root) {
  'use strict';

  const RANKS = ['6','7','8','9','10','В','Д','К','Т'];
  const SUITS = ['♠','♥','♦','♣'];
  const RV = Object.fromEntries(RANKS.map((r,i)=>[r,i]));
  const deck = () => SUITS.flatMap(s=>RANKS.map(r=>r+s));
  const rank = c => String(c||'').slice(0,-1);
  const suit = c => String(c||'').slice(-1);
  const valid = c => RANKS.includes(rank(c)) && SUITS.includes(suit(c));

  const cost = (c,t) => RV[rank(c)]+1+(suit(c)===t?5:0);

  const beats = (a,d,t) => valid(a)&&valid(d)&&(
    (suit(a)===suit(d)&&RV[rank(d)]>RV[rank(a)]) ||
    (suit(d)===t&&suit(a)!==t)
  );

  const uniq = a => [...new Set(a||[])];

  function normalize(state={}) {
    const hand=uniq(state.hand||[]).filter(valid);
    const table=(state.table||[])
      .map(x=>({attack:x.attack,defense:x.defense||null}))
      .filter(x=>valid(x.attack));

    const used=new Set([
      ...hand,
      ...table.flatMap(x=>[x.attack,x.defense].filter(Boolean)),
      ...(state.discard||[])
    ]);

    return {
      hand,
      trump:SUITS.includes(state.trump)?state.trump:'♠',
      opponentCount:Math.max(0,Math.min(6,Number(state.opponentCount)||6)),
      discard:uniq(state.discard||[]),
      table,
      used
    };
  }

  function legalThrow(hand,table) {
    const ranks=new Set(table.flatMap(x=>
      [rank(x.attack),rank(x.defense)].filter(Boolean)
    ));
    return hand.filter(c=>ranks.has(rank(c)));
  }

  function coverPlans(hand,table,trump,limit=12) {
    const open=table.filter(x=>!x.defense);
    const out=[];

    function walk(i,left,chosen,spent) {
      if(out.length>=limit*4)return;

      if(i===open.length) {
        out.push({cards:chosen.slice(),left:left.slice(),cost:spent});
        return;
      }

      const a=open[i].attack;

      for(const d of left) {
        if(beats(a,d,trump))
          walk(i+1,left.filter(x=>x!==d),
            [...chosen,{attack:a,defense:d}],
            spent+cost(d,trump));
      }
    }

    walk(0,hand.slice(),[],0);
    return out.sort((a,b)=>a.cost-b.cost).slice(0,limit);
  }

  function rng(seed) {
    let x=seed|0;
    return ()=>{
      x^=x<<13;
      x^=x>>>17;
      x^=x<<5;
      return (x>>>0)/4294967296;
    };
  }

  function sampleHands(available,n,size,seed) {
    const random=rng(seed),out=[];

    for(let k=0;k<n;k++) {
      const a=available.slice();

      for(let i=a.length-1;i>0;i--) {
        const j=Math.floor(random()*(i+1));
        [a[i],a[j]]=[a[j],a[i]];
      }

      out.push(a.slice(0,size));
    }

    return out;
  }

  function attackAnalysis(s,options={}) {
    const samples=Math.max(200,Math.min(12000,
      Number(options.samples)||2500));

    const candidates=s.hand.filter(c=>
      !s.table.length ||
      s.table.some(t=>rank(t.attack)===rank(c)||
        (t.defense&&rank(t.defense)===rank(c)))
    );

    const unknown=deck().filter(c=>!s.used.has(c));
    const hands=sampleHands(
      unknown,samples,Math.min(s.opponentCount,unknown.length),137
    );

    const scored=candidates.map(card=>{
      const trial=[...s.table,{attack:card,defense:null}];
      let noCover=0,coverCost=0,throwChance=0;

      for(const h of hands) {
        const plans=coverPlans(h,trial,s.trump,1);
        if(!plans.length) noCover++;
        else coverCost+=plans[0].cost;
        if(legalThrow(h,trial).length) throwChance++;
      }

      const p=noCover/samples;
      const avg=coverCost/Math.max(1,samples-noCover);
      const own=cost(card,s.trump);

      const score=p*18+(1-p)*Math.min(12,avg*.65)
        -own*.55-(throwChance/samples)*3;

      return {
        card,score,
        estimatedOpponentThrowChance:throwChance/samples,
        estimatedChanceOpponentCannotCover:p,
        estimatedChanceOpponentCanCover:1-p,
        averageOpponentCoverCost:avg,
        cost:own
      };
    }).sort((a,b)=>b.score-a.score);

    return {
      bestCard:scored[0]?.card||null,
      bestCards:scored.slice(0,3).map(x=>x.card),
      candidates:scored,
      estimatedOpponentThrowChance:
        scored[0]?.estimatedOpponentThrowChance||0,
      mode:'attack',
      version:'2.1.0'
    };
  }

  function defenseAnalysis(s) {
    const plans=coverPlans(s.hand,s.table,s.trump,12).map(p=>{

      // Считаем стоимость именно потраченных карт.
      // Чем дешевле отбой, тем лучше.
      const spentCost=p.cards.reduce(
        (v,x)=>v+cost(x.defense,s.trump),0
      );

      // Дополнительный штраф за расход козырей.
      const trumpSpent=p.cards.filter(
        x=>suit(x.defense)===s.trump
      ).length;

      const score=spentCost+trumpSpent*8;

      return {...p,score};
    }).sort((a,b)=>a.score-b.score);

    const best=plans[0];

    if(!s.table.some(x=>!x.defense))
      return {
        bestCard:null,bestCards:[],candidates:[],
        mode:'finish',
        message:'Все открытые атаки покрыты. Проверь, закончилась ли подача.',
        version:'2.1.0'
      };

    return {
      bestCard:best?.cards[0]?.defense||null,
      bestCards:best?.cards.map(x=>x.defense)||[],
      candidates:plans.map(p=>({
        cards:p.cards.map(x=>x.defense),
        card:p.cards[0]?.defense||null,
        cost:p.score,
        plan:p.cards
      })),
      mode:'defense',
      version:'2.1.0'
    };
  }

  function analyze(state,options={}) {
    const s=normalize(state);
    const role=options.role||'attack';

    return role==='defense'||s.table.some(x=>!x.defense)
      ?defenseAnalysis(s)
      :attackAnalysis(s,options);
  }

  function probabilityCanCover(hand,attacks,trump) {
    return coverPlans(
      hand,
      attacks.map(a=>typeof a==='string'
        ?{attack:a,defense:null}:a),
      trump,1
    ).length>0;
  }

  const api={
    version:'2.1.0',
    deck,normalize,beats,analyze,
    analyzeAttack:(s,o)=>attackAnalysis(normalize(s),o),
    analyzeDefense:s=>defenseAnalysis(normalize(s)),
    probabilityCanCover
  };

  root.DurakEngine=api;

  if(typeof module!=='undefined'&&module.exports)
    module.exports=api;

})(typeof window!=='undefined'?window:globalThis);
