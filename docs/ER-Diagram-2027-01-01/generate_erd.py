import json, pathlib, math, textwrap, re, sys, zipfile, hashlib
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch, Rectangle
from matplotlib.backends.backend_pdf import PdfPages
from matplotlib import rcParams
from PIL import Image
root=pathlib.Path(sys.argv[1]); data=json.loads((root/'Schema-Snapshot.json').read_text(encoding='utf-8-sig')); models=data['models']
groups=[
 ('01 • Identity & provider','User ProviderApplication ProviderProfession ProviderOffering ProviderConsultation ProviderOnboardingConfig','#245E9B'),
 ('02 • Catalog & discovery','Category Service ServiceDetail HeroConfig HomeSection Cart Review','#087F75'),
 ('03 • Booking & dispatch','Booking BookingPaymentRecord BookingMatchTrace BookingMessage SearchTimeoutConfig','#5B51A6'),
 ('04 • Finance & settlement','Invoice ProviderLedgerEntry ProviderSettlement Withdrawal FinanceLock BillingRule BillingRuleVersion BillingSettings BillingAuditLog','#9B5A14'),
 ('05 • Support & notification','SupportThread SupportMessage Notification PushSubscription','#9D3D65'),
 ('06 • Operational controls','Counter RateLimitBucket','#596778')]
grouped=set(); modules=[]
for title,names,color in groups:
 ns=[n for n in names.split() if n in models]
 grouped.update(ns);modules.append((title,ns,color))
extra=sorted(set(models)-grouped)
if extra: modules.append(('07 • Other current models',extra,'#596778'))
module_of={n:(title,color) for title,names,color in modules for n in names}
# Logical ID links are documented only when the named path exists. No database constraint is implied.
logical={
 'BillingAuditLog':{'entityId':'Polymorphic entity (by entityType)'},
 'BillingRule':{'scope.categoryIds':'Category','scope.serviceIds':'Service'},
 'Booking':{'items.categoryId':'Category','items.serviceGroupId':'Service','items.subServiceId':'Service.subServices','items.variantId':'Service.variants / subServices.variants','notifiedProviders':'User','declinedProviders':'User','items.eligibleProfessionSnapshots.professionId':'ProviderProfession','assignedProfessionSnapshot.professionId':'ProviderProfession'},
 'BookingMatchTrace':{'distinctOfferedProviderIds':'User','offers.providerId':'User','excludedCandidates.providerId':'User','acceptedSummary.providerId':'User','events.providerId':'User'},
 'Cart':{'items.categoryId':'Category','items.serviceGroupId':'Service','items.serviceId':'Service','items.subServiceId':'Service.subServices','items.variantId':'Service.variants / subServices.variants','items.providerId':'User'},
 'HomeSection':{'cards.subServiceId':'Service.subServices','cards.variantId':'Service.variants / subServices.variants'},
 'Invoice':{'serviceId':'Service','items.serviceGroupId':'Service','items.subServiceId':'Service.subServices','items.variantId':'Service.variants / subServices.variants','items.professionSnapshot.professionId':'ProviderProfession'},
 'Notification':{'relatedEntityId':'Polymorphic entity (by relatedEntityType)'},
 'ProviderApplication':{'selectedOfferings.subServiceId':'Service.subServices','selectedOfferings.variantId':'Service.variants / subServices.variants','selectedProfessionIds':'ProviderProfession','approvedProfessionIds':'ProviderProfession'},
 'ProviderOffering':{'subServiceId':'Service.subServices','variantId':'Service.variants / subServices.variants'},
 'ProviderLedgerEntry':{'serviceId':'Service / service order reference (verify application semantics)'},
 'Service':{'eligibleProfessionIds':'ProviderProfession','variants.eligibleProfessionIds':'ProviderProfession','subServices.eligibleProfessionIds':'ProviderProfession','subServices.variants.eligibleProfessionIds':'ProviderProfession'},
 'ServiceDetail':{'subServiceId':'Service.subServices'},
 'User':{'providerDetails.approvedProfessionIds':'ProviderProfession','providerDetails.pendingProfessionIds':'ProviderProfession','providerDetails.selectedCategoryIds':'Category','providerDetails.selectedOptions.subServiceId':'Service.subServices','providerDetails.selectedOptions.variantId':'Service.variants / subServices.variants','providerDetails.categoryRequests.selectedOptions.subServiceId':'Service.subServices','providerDetails.categoryRequests.selectedOptions.variantId':'Service.variants / subServices.variants'},
}
relations=[]
for n,m in models.items():
 single_unique={next(iter(i['keys'])) for i in m['indexes'] if i['unique'] and len(i['keys'])==1 and not i['partial'] and not i['sparse']}
 for f in m['fields']:
  dest=f.get('ref') or (('dynamic: '+f['refPath']) if f.get('refPath') else None)
  kind='Mongoose ref'
  if not dest: dest=logical.get(n,{}).get(f['path']);kind='Logical ID (not ref)'
  if dest:
   many=f['array'] or f['ancestorArray']
   source_card='0..1' if not many and (f['unique'] or f['path'] in single_unique) else '0..N'
   target_card='0..N' if many else ('1' if f['required'] else '0..1')
   if kind!='Mongoose ref': source_card='0..N';target_card='0..N' if many else '0..1'
   relations.append(dict(source=n,target=dest,field=f['path'],kind=kind,source_card=source_card,target_card=target_card))
relations.sort(key=lambda x:(x['source'],x['target'],x['field']))
# All schema refs are accounted for; missing external model refs are identified.
refs=[r for r in relations if r['kind']=='Mongoose ref']
missing=[r for r in refs if r['target'] not in models and not r['target'].startswith('dynamic:')]
rcParams.update({'font.family':'DejaVu Sans','pdf.fonttype':42,'svg.fonttype':'none','font.size':10})
BG='#F4F7FA'; INK='#142438'; MUTED='#56687C'; LIGHT='#DEE6EF'
pages=[]
def figbase(title,sub,kind='SKILLNEAR  /  DATABASE ARCHITECTURE'):
 fig,ax=plt.subplots(figsize=(16,10));fig.patch.set_facecolor(BG);ax.set_xlim(0,1600);ax.set_ylim(1000,0);ax.set_axis_off();fig.subplots_adjust(0,0,1,1)
 ax.text(52,38,kind,color='#52677E',fontsize=10,fontweight='bold',va='top')
 ax.text(52,66,title,color=INK,fontsize=26,fontweight='bold',va='top')
 ax.text(54,116,sub,color=MUTED,fontsize=11,va='top')
 return fig,ax
def box(ax,x,y,w,h,color='#FFFFFF',stroke=LIGHT,r=14,lw=1):
 ax.add_patch(FancyBboxPatch((x,y),w,h,boxstyle=f'round,pad=0,rounding_size={r}',facecolor=color,edgecolor=stroke,linewidth=lw))
def tx(ax,x,y,s,**k):ax.text(x,y,s,va='top',color=k.pop('color',INK),**k)
def footer(ax,n):
 ax.plot([52,1548],[953,953],color=LIGHT,lw=0.8)
 tx(ax,52,966,'Source: current Mongoose definitions • schema-only snapshot • not production data',fontsize=8.5,color=MUTED)
 ax.text(1548,974,f'{n:02d}',ha='right',va='center',color=MUTED,fontsize=9)
def save(fig,ax,pdf,label,svg=False,png=False):
 footer(ax,len(pages)+1);fig.canvas.draw()
 # Verify every text extent stays inside the page canvas (including labels).
 renderer=fig.canvas.get_renderer();fw,fh=fig.canvas.get_width_height()
 invalid=[]
 for t in ax.texts:
  bb=t.get_window_extent(renderer)
  if bb.x0 < -1 or bb.y0 < -1 or bb.x1>fw+1 or bb.y1>fh+1: invalid.append(t.get_text())
 if invalid: raise RuntimeError(f"Clipped text on {label}: {invalid}")
 pdf.savefig(fig);pages.append(label)
 if svg:fig.savefig(root/(label+'.svg'))
 if png:fig.savefig(root/(label+'.png'),dpi=115)
 plt.close(fig)
def overview(pdf):
 f,a=figbase('SkillNear | complete ER overview',f"{len(models)} collections • {len(refs)} schema references • {len(relations)-len(refs)} logical ID links • MongoDB / Mongoose")
 # six group cards layout; no crossing bands; relationships in next pages
 for k,(title,names,col) in enumerate(modules):
  x=52+(k%3)*506;y=160+(k//3)*365;w=484;h=344
  box(a,x,y,w,h);box(a,x+16,y+16,w-32,48,col,col,10)
  tx(a,x+30,y+26,title,fontsize=13.5,color='white',fontweight='bold')
  tx(a,x+24,y+80,f'{len(names)} collections',fontsize=10,color=MUTED)
  for j,n in enumerate(names):
   tx(a,x+25,y+111+j*23,n,fontsize=10.7,fontweight='medium')
   a.text(x+w-24,y+111+j*23,f"{len(models[n]['fields'])} fields",ha='right',va='top',fontsize=8.5,color=MUTED)
 if len(modules)>6:raise RuntimeError('Unexpected seventh module; update overview layout.')
 tx(a,54,900,'Read next: relationship diagrams by module, then entity cards. Full field/index dictionary is supplied separately.',fontsize=10,color=MUTED)
 save(f,a,pdf,'01-ER-Overview',svg=True,png=True)
def entity_pages(pdf,title,names,col):
 for q in range(0,len(names),6):
  chunk=names[q:q+6];f,a=figbase(title+' | entities', 'Primary identifiers, selected business fields and references. Full fields / nested attributes in Data-Dictionary.md.')
  for k,n in enumerate(chunk):
   x=52+(k%3)*506;y=159+(k//3)*388;w=484;h=365; m=models[n]
   box(a,x,y,w,h);box(a,x,y,w,55,col,col,13)
   tx(a,x+18,y+13,n,fontsize=14.5,color='white',fontweight='bold')
   tx(a,x+18,y+67,m['collection'],fontsize=10,color=MUTED)
   fields=m['fields']; rootfs=[p for p in fields if '.' not in p['path'] and p['path'] not in ('__v','createdAt','updatedAt')]
   idfields=[p for p in rootfs if p['path']=='_id']; referenced=[p for p in rootfs if p.get('ref') and p['path']!='_id']
   others=[p for p in rootfs if p not in idfields and p not in referenced]
   chosen=(idfields+referenced+others)[:10]
   for j,b in enumerate(chosen):
    ry=y+101+j*22
    if j%2==0:a.add_patch(Rectangle((x+12,ry-2),w-24,21,facecolor='#F5F8FC',edgecolor='none'))
    label=('PK ' if b['path']=='_id' else 'REF ' if b.get('ref') else '    ')+b['path']
    typ=b.get('ref') or b['type']
    tx(a,x+19,ry,label[:42],fontsize=9.1,fontweight='bold' if b['path']=='_id' or b.get('ref') else 'normal')
    a.text(x+w-19,ry,typ[:26],ha='right',va='top',fontsize=8.5,color=MUTED)
   tx(a,x+19,y+h-31,f"{len(fields)} schema paths | {len(m['indexes'])} indexes | {sum(r['source']==n for r in relations)} links",fontsize=9,color=MUTED)
  save(f,a,pdf,'Entities-'+re.sub(r'[^a-zA-Z0-9]+','-',title).strip('-')+f'-{q//6+1}',png=(title.startswith('03') and q==0))
def relationship_pages(pdf,title,names,col):
 rs=[r for r in relations if r['source'] in names]
 # Group by source,target,type,cardinality; split into short field labels.
 grouped={}
 for r in rs:
  key=(r['source'],r['target'],r['kind'],r['source_card'],r['target_card'])
  grouped.setdefault(key,[]).append(r['field'])
 rows=[]
 for key,fields in grouped.items():
  for fld in fields:
   rows.append((key,fld))
 if not rows:
  f,a=figbase(title+' | relationships','No explicit Mongoose references or identified logical ID links originate from these models.')
  box(a,52,170,1496,115);tx(a,76,200,'Independent operational collections',fontsize=16,fontweight='bold')
  tx(a,76,238,'These models use their own identifiers and application-level controls.',fontsize=11,color=MUTED);save(f,a,pdf,'Relations-'+title[:2]+'-1');return
 for q in range(0,len(rows),11):
  f,a=figbase(title+' | relationships', 'Cardinality at each endpoint • solid = Mongoose ref • dashed = logical ID; MongoDB does not enforce foreign keys.')
  tx(a,57,150,'REFERENCING COLLECTION',fontsize=9,color=MUTED,fontweight='bold')
  tx(a,550,150,'REFERENCE PATH / RELATIONSHIP',fontsize=9,color=MUTED,fontweight='bold')
  tx(a,1180,150,'REFERENCED ENTITY',fontsize=9,color=MUTED,fontweight='bold')
  for j,(key,field) in enumerate(rows[q:q+11]):
   src,dst,kind,sc,tc=key;y=179+j*66
   box(a,52,y,1496,59,'#FFFFFF',LIGHT,8)
   box(a,64,y+8,320,43,col,col,8)
   tx(a,76,y+18,src,fontsize=11,color='white',fontweight='bold')
   dstcol=module_of.get(dst,('', '#596778'))[1];box(a,1184,y+8,352,43,dstcol,dstcol,8)
   destlines=textwrap.wrap(dst,width=39)
   tx(a,1195,y+11 if len(destlines)>1 else y+18,'\n'.join(destlines),fontsize=9.2,color='white',fontweight='bold',linespacing=1.0)
   a.plot([384,1184],[y+41,y+41],color='#6A8198',lw=1.2,ls='-' if kind=='Mongoose ref' else '--')
   a.add_patch(FancyArrowPatch((1154,y+41),(1180,y+41),arrowstyle='-|>',mutation_scale=11,color='#6A8198',lw=1.1))
   tx(a,397,y+18,sc,fontsize=9.8,color=MUTED,fontweight='bold')
   a.text(1166,y+18,tc,fontsize=9.8,color=MUTED,fontweight='bold',ha='right',va='top')
   tx(a,510,y+12,field,fontsize=9.6,color=INK,fontweight='medium')
   tx(a,510,y+27,'declared reference' if kind=='Mongoose ref' else 'logical reference; verify application semantics',fontsize=7.4,color=MUTED)
  tx(a,53,916,'0..N = zero or many; 0..1 = optional single; 1 = required single per containing document / embedded row.',fontsize=8.7,color=MUTED)
  save(f,a,pdf,'Relations-'+title[:2]+f'-{q//11+1}',png=(title.startswith('04') and q==0))
with PdfPages(root/'SkillNear-Complete-ER-Diagram.pdf') as pdf:
 overview(pdf)
 for title,ns,col in modules:
  entity_pages(pdf,title,ns,col);relationship_pages(pdf,title,ns,col)
# Full machine-readable field/index dictionary plus textual relationship inventory
lines=['# SkillNear — Complete database dictionary','',f"Snapshot: {data['extractedAt']} (UTC). {len(models)} collections; {sum(len(m['fields']) for m in models.values())} schema paths; {len(refs)} declared references; {len(relations)-len(refs)} logical links.",'','MongoDB document model, not SQL: _id identifies documents. Mongoose ref is a population hint, not enforced foreign key. Embedded paths are nested in the owning document; array cardinalities are per document. Duplicated legacy aliases are shown as declared, not treated as separate entities. No production records or secret values are included.','']
for title,names,col in modules:
 lines.extend(['## '+title,''])
 for n in names:
  m=models[n]; lines.extend([f'### {n} — \`{m["collection"]}\`','', '| Field path | Type | Required | Unique¹ | Reference / enum |','|---|---|---|---|---|'])
  for p in m['fields']:
   notes=(p['ref'] or (('dynamic: '+p['refPath']) if p['refPath'] else logical.get(n,{}).get(p['path'],'')))
   if p['enum']:notes+=' enum: '+', '.join(map(str,p['enum']))
   if not p['select']:notes+='; excluded from default selection'
   lines.append('| '+' | '.join(str(s).replace('|','\\|').replace('\n',' ') for s in [p['path'],p['type'],'yes' if p['required'] else 'no','yes' if p['unique'] else '—',notes])+' |')
  lines.extend(['','Indexes:'])
  for i in m['indexes']:lines.append('- \`'+json.dumps(i,ensure_ascii=False,default=str)+'\`')
  if not m['indexes']: lines.append('- No explicit schema indexes.')
  lines.append('')
lines.extend(['¹ Unique field option; compound and partial indexes are listed separately.','', '## Relationship inventory','', '| Source | Path | Target | Kind | Source end | Target end |','|---|---|---|---|---|---|'])
for r in relations:lines.append('| '+' | '.join(r[k].replace('|','\\|') for k in ('source','field','target','kind','source_card','target_card'))+' |')
(root/'Data-Dictionary.md').write_text('\n'.join(lines),encoding='utf-8')
(root/'Relationship-Inventory.json').write_text(json.dumps(relations,indent=2),encoding='utf-8')
verified=sum(len(m['fields']) for m in models.values())
readme=f"""# SkillNear database ER documentation

- SkillNear-Complete-ER-Diagram.pdf: {len(pages)} landscape vector pages; all collections, grouped entity cards and complete relationship diagrams.
- 01-ER-Overview.svg: scalable collection overview.
- 01-ER-Overview.png: quick overview.
- Data-Dictionary.md: all {verified} field paths, nested attributes, enums, indexes and all relationship references.
- Schema-Snapshot.json: snapshot extracted from current Mongoose model definitions (no actual data or key values).
- Relationship-Inventory.json: machine-readable references and cardinalities.
- Extra PNGs: selected detailed diagrams for visual review.

Source snapshot: {data['extractedAt']}. {len(models)} Mongoose collections, {len(refs)} declared references, {len(relations)-len(refs)} logical ID relationships. Logical IDs are explicitly marked, not asserted as DB constraints. Schema declaration and app-level behavior differ; this is an as-built schema diagram, not proof of data integrity. No live database queries or modifications.

## Verification
- All model files loaded and all registered models included in exactly one module.
- All declared Mongoose reference paths included in relationship inventory.
- Checked text bounding boxes on every rendered page (no clipping beyond page bounds).
- Missing referenced model names: {json.dumps(missing,ensure_ascii=False)}.
- No application code changed.
"""
assert set(module_of)==set(models)
assert len(models)==len(data['files']),f"model file count {len(data['files'])} vs model count {len(models)}"
assert not missing,missing
(root/'README.md').write_text(readme,encoding='utf-8')
print(json.dumps({'collections':len(models),'fields':verified,'declaredRefs':len(refs),'logicalLinks':len(relations)-len(refs),'pages':len(pages),'files':[p.name for p in root.iterdir()]}))

