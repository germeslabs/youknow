/* A full market: 21 more sample sellers with their own random sequence, so the first three keep their numbers. */
{let z=77;const rn=()=>{z=(z*16807)%2147483647;return z/2147483647};
 const X=[['Kestrel','Follows large trades'],['Northlight','Reads order books'],['Basalt','Only strong signals'],['Quorum','Asks five models'],['Oriel','News and prices'],['Tidewater','Funding rates'],['Lantern','Short momentum'],['Umber','Slow and steady'],['Halyard','Volatility model'],['Saltmarsh','Mean reversion'],['Fennel','Small and cheap'],['Longshore','Looks for rare moves'],['Vesper','Evening hours expert'],['Plumb','Simple averages'],['Cinder','Bets against the crowd'],['Osprey','Watches ETH and SOL together'],['Thicket','Many weak signals'],['Marrow','Price patterns'],['Junction','Copies the trend'],['Patchwork','Just started'],['Cobalt','Just started']],PR=[3,5,2,8,3,1,2,1,5,2,1,10,3,1,2,5,1,2,1,1,2];
 const mix=(ps,r)=>score(ps,OUT[r]);
 X.forEach(([n,d],k)=>{const i=SELL.length,P=PR[k],from=k>18?11:1,skill=.5+rn()*.18,sure=55+rn()*20;SELL.push({n,d,P,cap:20,a:`0x${(4096+Math.floor(rn()*61000)).toString(16)}…${(4096+Math.floor(rn()*61000)).toString(16)}`});
  for(let r=from;r<=24;r++)E[r+'-'+i]={id:r+'-'+i,r,i,ps:OUT[r].map(o=>{const c=Math.round(Math.min(80,sure+rn()*8));return(rn()<skill?o:1-o)?c:100-c}),sold:3+Math.floor(rn()*15)};
  if(k===3||k===11)E['14-'+i].sold=20;
  /* the sample keeps Meridian first: flip lucky calls until the record is below it */
  for(let r=from;r<=13;r++){let h=0,c=0;for(let q=from;q<=r;q++)h+=E[q+'-'+i].ps.filter((p,j)=>(p>50)===(OUT[q][j]===1)).length,c+=2;if(c>=10&&h/c>.66)E[r+'-'+i].ps=OUT[r].map(o=>o?42:58)}})}
