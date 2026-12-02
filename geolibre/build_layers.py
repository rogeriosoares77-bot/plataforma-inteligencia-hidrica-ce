import json, numpy as np, geopandas as gpd, pandas as pd, openpyxl
from shapely.geometry import shape, Point, Polygon, MultiPolygon, LineString
from shapely.ops import linemerge, unary_union
S='/tmp/claude-0/-home-claude/b227ace8-29b6-5e08-b723-dd1c23d0f7f8/scratchpad'; B='/home/claude/build'
d=open(B+'/app29d.js').read(); D=json.loads(d[d.index('{'):d.rindex('}')+1])
dec=lambda r:[(x/1e5,y/1e5) for x,y in np.cumsum(np.array(r).reshape(-1,2),axis=0)]
ST={'AT':'Ativo','PE':'Pendente','CA':'Cancelado','SU':'Suspenso'}
MATCH={'compat':'Correspondência compatível','validar':'Sujeita à validação','sobrep':'Inconclusiva - sobreposição','sem':'Inconclusiva - sem perímetro no ponto','semcoord':'Sem coordenada'}
rows=[]
for k,v in D['IM'].items():
    polys=[]
    for pl in v['g']:
        rr=[dec(r) for r in pl]
        if len(rr[0])>=4: polys.append(Polygon(rr[0],[r for r in rr[1:] if len(r)>=4]))
    g=MultiPolygon(polys).buffer(0) if polys else None
    c=v.get('cov') or {}
    n=c.get('n') or 0
    rows.append({'cod_imovel':k,'situacao':ST.get(v['st'],v['st']),'condicao':v['cond'],'tipo':v['tipo'],'area_ha':v['a'],'modulos_fiscais':v['mf'],'municipio_car':v['mun'],'inscricao':v['cri'],'atualizacao':v['atu'],
      'veg_lenhosa_est_ha':c.get('arb',0)+c.get('umid',0) if c else None,'herbacea_est_ha':c.get('herb'),'antropico_est_ha':(c.get('agri',0)+c.get('urb',0)+c.get('solo',0)) if c else None,'agua_ha':c.get('agua'),'app30m_agua_est_ha':c.get('app'),
      'veg_lenhosa_pct':round((c.get('arb',0)+c.get('umid',0))/n*100,1) if n else None,'rl_minima_20pct_ha':round(v['a']*0.2,2),'pixel_m':c.get('res'),'geometry':g})
car=gpd.GeoDataFrame(rows,crs=4326)
wb=openpyxl.load_workbook('/mnt/user-data/attachments/b227ace8-29b6-5e08-b723-dd1c23d0f7f8/f21a4bbf-propriedades_2026-12-01_2026-12-02.xlsx',read_only=True)
xr=list(wb.active.iter_rows(values_only=True)); H=xr[0]; X={str(r[0]):dict(zip(H,r)) for r in xr[1:]}
pr=[]
for p in D['props']:
    pid,la,lo,munD,ap,at,proj,atv,ult,vis,munPt,st,cod,cand,mot,hid=p
    if la is None: continue
    hid=hid or {}
    pr.append({'id_ateg':pid,'municipio':str(munD).title(),'municipio_coord':munPt,'atividade':str(atv).title(),'projeto':proj,'area_total_ateg_ha':at,'area_prod_ateg_ha':ap,'visitas':vis,'ultima_visita':ult,
      'correspondencia':MATCH[st],'cod_car_indicado':cod,'candidatos_car':';'.join(cand),'motivos':'; '.join(mot),'bacia':hid.get('bac'),'dist_drenagem_km':hid.get('dd'),'ordem_drenagem':hid.get('ord'),'subbacia_exutorio':hid.get('sbMun'),
      '_imovel':X[pid]['Imóvel (nome da propriedade)'],'_produtor':X[pid]['Produtor'],'_tecnico':X[pid]['Técnico'],'_supervisor':X[pid]['Supervisor'],'geometry':Point(lo,la)})
pts=gpd.GeoDataFrame(pr,crs=4326)
# validação independente com GeoPandas (mesma lógica da junção da GeoLibre)
j=gpd.sjoin(pts[['id_ateg','geometry']],car[['cod_imovel','geometry']],predicate='within',how='left')
nc=j.groupby('id_ateg').cod_imovel.count()
print('pontos',len(pts),'com 1 CAR',(nc==1).sum(),'com >1',(nc>1).sum(),'sem',(nc==0).sum())
bac=gpd.read_file(S+'/bac.gpkg').to_crs(4326); print(bac.columns.tolist(), len(bac))
# drenagem
acc=np.load(S+'/hyd_acc.npy'); rcv=np.load(S+'/hyd_rcv.npy'); st=np.load(S+'/hyd_st.npy'); Hh,W=acc.shape; bb=[-41.45,-7.9025,-37.1975,-2.75]; res=0.0075
reg=np.array(__import__('PIL.Image',fromlist=['Image']).open(S+'/reg.png')); reg=reg[...,0] if reg.ndim==3 else reg
xy=lambda k:(bb[0]+(k%W+0.5)*res, bb[3]-(k//W+0.5)*res)
segs={}
for k in np.flatnonzero((acc>=50).ravel()):
    r=rcv.ravel()[k]
    if r<0 or reg.ravel()[k]==0: continue
    o=int(st.ravel()[k]); segs.setdefault(o,[]).append(LineString([xy(k),xy(r)]))
dr=gpd.GeoDataFrame([{'ordem_strahler':o,'geometry':linemerge(unary_union(v))} for o,v in sorted(segs.items())],crs=4326)
for g,n in [(pts,'propriedades_ateg'),(car,'imoveis_car'),(bac,'bacias'),(dr,'drenagem')]:
    g.to_file(f'{n}.geojson',driver='GeoJSON')
print(len(car), len(dr), car.area_ha.sum())
