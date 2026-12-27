import json
s="""¡Acho,|0.09|0.65 pa|0.73|0.81 lo|0.85|0.89 que|0.97|1.01 estéh|1.05|1.25 haciendo!|1.27|1.97 Ha|2.17|2.25 llegao|2.33|2.57 la|2.61|2.65 herramienta|2.69|3.21 del|3.29|3.37 año:|3.45|3.81 ¡el|3.93|4.09 customizaor|4.17|4.89 del|4.97|5.05 Santo|5.13|5.45 Cristo|5.53|5.85 de|5.89|5.93 Cieza!|6.01|6.61 Un|6.94|6.97 kit|7.05|7.21 de|7.29|7.33 diéh.|7.37|7.77 En|7.93|8.01 tréh|8.09|8.33 dé,|8.41|8.61 y|8.73|8.77 en|8.81|8.89 tu|8.97|9.05 móvi.|9.13|9.57 ¿Melena|9.80|10.01 larga?|10.09|10.57 La|10.73|10.81 tiene.|10.89|11.41 ¿Rizoh?|11.53|12.19 También.|12.22|12.85 ¿Recogío?|12.97|13.79 ¡Bien|13.82|14.09 bonico!|14.21|14.81 Cámbiale|15.10|15.37 la|15.45|15.53 falda:|15.61|16.11 morá,|16.22|16.61 verde,|16.65|17.09 blanca...|17.13|17.71 ¡y|17.74|17.85 con|17.93|18.09 su|18.17|18.25 bordao!|18.29|18.93 Sácalo|19.13|19.45 de|19.49|19.53 noche,|19.65|20.05 sácalo|20.09|20.41 de|20.45|20.49 día,|20.57|20.85 o|20.89|21.05 llévalo|21.09|21.37 a|21.39|21.42 la|21.45|21.53 Basílica|21.61|21.93 de|22.01|22.05 la|22.09|22.14 Asunción.|22.19|22.90 Entra|22.97|23.13 en|23.21|23.25 el|23.29|23.37 enlace|23.41|23.69 que|23.77|23.85 veh|23.89|23.93 en|23.97|24.01 pantalla,|24.05|24.77 haz|24.81|24.89 el|24.97|25.05 tuyo,|25.13|25.57 guarda|25.61|25.85 la|25.93|26.01 foto...|26.29|26.61 ¡y|26.65|26.73 compártelo|26.85|27.21 en|27.29|27.37 tuh|27.39|27.45 redeh!|27.53|28.10 ¡Y|28.17|28.22 etiqueta|28.25|28.73 a|28.79|28.85 ese|28.91|28.97 ciezano|29.05|29.37 que|29.45|29.53 lo|29.61|29.77 tié|29.81|29.93 que|30.01|30.09 vé!|30.17|30.57"""
W=[[a,float(b),float(c)] for a,b,c in (x.split('|') for x in s.split())]
fix={'estéh':'estés','diéh.':'diez.','móvi.':'móvil.','¿Rizoh?':'¿Rizos?','veh':'ves','tuh':'tus','redeh!':'redes!','vé!':'ver!'}
o=[]
for a,b,c in W:
    if a=='dé,': o[-1]=['3D',o[-1][1],c]; continue
    o.append([fix.get(a,a),b,c])
T="¡Acho, / pa lo que estés haciendo! | Ha llegao / la herramienta del año: | ¡el customizaor / del Santo Cristo / de Cieza! | Un kit de diez. | En 3D, y / en tu móvil. | ¿Melena larga? / La tiene. | ¿Rizos? / También. | ¿Recogío? / ¡Bien bonico! | Cámbiale la falda: | morá, verde, blanca... | ¡y con / su bordao! | Sácalo de noche, | sácalo de día, | o llévalo a la Basílica / de la Asunción. | Entra en el enlace / que ves en pantalla, | haz el tuyo, | guarda la foto... | ¡y compártelo / en tus redes! | ¡Y etiqueta a ese ciezano / que lo tié que ver!"
i=0;C=[]
for scr in T.split('|'):
    L=[]
    for l in scr.split('/'):
        ws=l.split(); assert [x.strip(',') for x in ws]==[x[0].strip(',') for x in o[i:i+len(ws)]],(ws,[x[0] for x in o[i:i+len(ws)]])
        L.append([[w]+x[1:] for w,x in zip(ws,o[i:i+len(ws)])]); i+=len(ws)
    C.append(L)
assert i==len(o)
open('build/cap.js','w').write('CAP='+json.dumps(C,ensure_ascii=False))
print(len(C),'pantallas')
