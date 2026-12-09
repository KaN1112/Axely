import { world, GameMode, ItemStack } from '@minecraft/server';

const species = ['oak','spruce','birch','jungle','acacia','dark_oak','cherry','pale_oak','mangrove'];
const logs = new Map(species.map(s => [`minecraft:${s}_log`, `minecraft:${s}_leaves`]));
const axes = new Set(['wooden','stone','iron','golden','diamond','netherite','copper'].map(s => `minecraft:${s}_axe`));
const soil = new Set(['grass_block','dirt','coarse_dirt','podzol','rooted_dirt','mud','moss_block','mycelium','dirt_with_roots'].map(s => `minecraft:${s}`));
const dirs = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
const key = p => `${p.x},${p.y},${p.z}`;
const add = (p,x,y,z) => ({x:p.x+x,y:p.y+y,z:p.z+z});
const mark = (d,p) => `axely:placed:${d.id}:${key(p)}`;
const read = (d,p) => { const b=d.getBlock(p); if(!b) throw Error('Unloaded block'); return b; };
const protectedLog = (d,p) => world.getDynamicProperty(mark(d,p)) === true;

// Root is virtual because the vanilla break already happened.
function plan(d,root,id) {
  if (!soil.has(read(d,add(root,0,-1,0)).typeId)) return [];
  const queue=[root], seen=new Set([key(root)]), found=[root];
  for(let i=0;i<queue.length;i++) {
    for(const [x,y,z] of dirs) {
      const p=add(queue[i],x,y,z), k=key(p);
      if(seen.has(k)) continue;
      seen.add(k);
      const b=read(d,p);
      if(b.typeId!==id) continue;
      if(p.y<root.y || p.y-root.y>31 || Math.abs(p.x-root.x)>5 || Math.abs(p.z-root.z)>5 || protectedLog(d,p)) return [];
      found.push(p); queue.push(p);
      if(found.length>128) return [];
    }
  }
  const base=found.filter(p=>p.y===root.y);
  if(base.length!==1 && (base.length!==4 || new Set(base.map(p=>p.x)).size!==2 || new Set(base.map(p=>p.z)).size!==2)) return [];
  if(base.some(p=>!soil.has(read(d,add(p,0,-1,0)).typeId))) return [];
  const top=Math.max(...found.map(p=>p.y));
  if(top-root.y<2) return [];
  const leaves=new Set();
  for(const p of found.filter(p=>p.y>=top-2)) {
    for(let x=-1;x<=1;x++) for(let y=-1;y<=2;y++) for(let z=-1;z<=1;z++) {
      const q=add(p,x,y,z), b=read(d,q);
      if(b.typeId===logs.get(id) && b.permutation.getState('persistent_bit')!==true) leaves.add(key(q));
    }
    if(leaves.size>=3) break;
  }
  if(leaves.size<3) return [];
  return found.slice(1).sort((a,b)=>b.y-a.y);
}

world.afterEvents.playerPlaceBlock.subscribe(({block,dimension})=>{
  try { if(logs.has(block.typeId)) world.setDynamicProperty(mark(dimension,block.location),true); }
  catch(e) { console.warn(`[Axely] Placement: ${e}`); }
});

world.afterEvents.playerBreakBlock.subscribe(e=>{
  try {
    const {player,dimension:d,block,brokenBlockPermutation,itemStackBeforeBreak}=e;
    const root=block.location, id=brokenBlockPermutation.type.id;
    if(!logs.has(id)) return;
    const placed=protectedLog(d,root);
    if(placed) { world.setDynamicProperty(mark(d,root),undefined); return; }
    if(!player.isSneaking || !axes.has(itemStackBeforeBreak?.typeId)) return;
    const mode=player.getGameMode(), creative=mode===GameMode.Creative;
    if(!creative && mode!==GameMode.Survival) return;
    const inv=player.getComponent('minecraft:inventory')?.container;
    const slot=player.selectedSlotIndex, tool=inv?.getItem(slot);
    if(!inv || !tool || tool.typeId!==itemStackBeforeBreak.typeId) return;
    const dur=tool.getComponent('minecraft:durability');
    if(!creative && !dur) return;
    const unbreaking=tool.getComponent('minecraft:enchantable')?.getEnchantment('unbreaking')?.level ?? 0;
    const targets=plan(d,root,id);
    let count=0;
    for(const p of targets) {
      const b=read(d,p);
      if(b.typeId!==id || protectedLog(d,p)) break;
      if(!creative && dur.damage>=dur.maxDurability) break;
      const damage=!creative && Math.random()<1/(unbreaking+1);
      const broken=damage && dur.damage+1>=dur.maxDurability;
      b.setType('minecraft:air'); count++;
      if(!creative) {
        if(broken) inv.setItem(slot,undefined);
        else if(damage) { dur.damage++; inv.setItem(slot,tool); }
        d.spawnItem(new ItemStack(id,1),add(p,0.5,0.5,0.5));
      }
      if(broken) break;
    }
    if(count) player.onScreenDisplay.setActionBar(`Axely | ${count+1} logs`);
  } catch(e) { console.warn(`[Axely] Felling: ${e}`); }
});
