# Mejoras de BARCOMP · diciembre de 2026

Qué se agregó, cómo se usa y para qué sirve en el taller.

## Dónde está cada cosa

| Quiero… | Voy a… |
|---|---|
| Sumar dobleces con signo, a mi manera | Estudio › Relaciones › Secciones |
| Ángulo entre dos caras de la barra | Estudio › Relaciones › Caras y planos |
| Saber qué doblez mover y cuánto | Estudio › Predicción › Qué doblez mover |
| Saber si mis tolerancias alcanzan | Estudio › Predicción › Tolerancias |
| Tengo lecturas y no sé de qué doblez son | Estudio › Lecturas › Lecturas sueltas |
| Comparar varias piezas medidas | Estudio › Lecturas › Lote |
| Hoja tipo Excel con datos de la barra | Estudio › Hoja |
| Acomodar los dobleces en otro orden | Botón «Orden», en la tira de arriba |
| Material, peso, áreas, plan de corte | Modelar › Material y pandeo › Material |
| Cortes en ángulo, barrenos, marcas | Modelar › Material y pandeo › Extremos y marcas |
| La misma pieza con y sin peso, pines o pandeo | Modelar › Sujeción y carga › Comparar |

En el teléfono, Estudio se abre desde ☰.

## Estudio

**De dónde salen los ángulos.** Si hay una pieza medida, Relaciones y «Qué doblez mover» usan
los ángulos **reales** del reporte de la pieza activa. Arriba, en «Cifras de», se cambia a otra
pieza, al diseño, al tablero o a lo compensado; cuando son los nominales, la pantalla lo dice. Si falta la lectura
de un doblez, la suma que lo usa sale «—»: no se rellena con el nominal. En la Hoja, una fórmula
sin nombre de barra sigue leyendo el diseño: escriba el de la pieza, `=SECCION("A";"mi pieza")`.

**Diseño, real y compensado.** Cada sección y cada par de caras enseña las tres cifras juntas: lo
que pide el plano, lo que salió y lo que hay que mandar a máquina para llegar. Lo compensado sale
del reporte de ángulos (el mismo tablero que crearía «Por ángulos», sin tener que crearlo) o, si
mira un modelo con Δ, de ese modelo. En la Hoja se cita como `"mi pieza · comp"`.

### Secciones
Una sección es un grupo de dobleces que usted elige, seguidos o salteados, y que se suman
con signo.

1. «+ Sección», o «Automáticas» para que arme las de plano, las de canto y las rachas seguidas.
2. Toque cada doblez: suma, resta o queda fuera. También acepta rangos: `3-7, 9`.
3. Arriba se decide hacia qué cara es positivo, por separado para plano y canto.
4. Ponga meta y tolerancia si las tiene.

Con «+ Operación» se suman y restan secciones entre sí. La tabla de abajo mide **todas las
barras con las mismas definiciones**: diseños, tableros y piezas medidas.

**Para qué sirve:** tener un estándar propio que se repite igual en cada pieza, sin depender
del 0 del escáner.

**Cuidado:** la suma de varios dobleces no siempre es el ángulo real entre los extremos. Si
entre ellos hay un doblez en otro plano, las dos cifras se separan. El programa lo avisa y
muestra ambas.

### Caras y planos
Toque una cara en el 3D (A, la referencia) y otra (B). Girar la vista no elige nada. Da siete
cifras, cada una con su dibujo: entre planos, interno, agudo, parte de plano, parte de canto,
torsión y separación. Los tres ángulos entre planos van siempre de 0 a 180°.

Guarde el par con un nombre y se medirá en todas las barras.

### Qué doblez mover
Elija la medida que salió mal (una sección, un par de caras, un doblez o la posición de la
punta) y la meta. La tabla dice cuánto cambia esa medida por cada grado de cada doblez y
propone cuánto dar a cada uno. Puede bloquear dobleces y poner un paso máximo.

«Crear modelo» hace uno **nuevo** con la corrección; el actual no se toca. El signo es el de
siempre: + dobla más y cierra el ángulo interno.

### Tolerancias
Junta la tolerancia de cada doblez y dice cuánto puede variar la medida: en el peor caso
(todos al límite) y en lo probable (RSS). La última columna señala qué doblez pesa más, que
es donde conviene cuidar el proceso.

### Lecturas sueltas
Pegue los ángulos aunque no sepa de qué doblez son. «Acomodar solo» los reparte por parecido
con el diseño y marca los dudosos, porque dos dobleces de ángulo parecido se confunden.
Corrija arrastrando y pase todo a una pieza medida.

### Lote
Media, dispersión, mínimo, máximo, fuera de tolerancia, Cpk y tendencia por doblez y por
sección. La tendencia sirve para ver si la máquina se está corriendo a lo largo del turno.

### Hoja
Se maneja como Excel: flechas, Tab, Enter, F2, F4, copiar y pegar, rellenar arrastrando.

| Fórmula | Da |
|---|---|
| `=INTERNO(3)` | interno de diseño del doblez 3 |
| `=DISENO(3;"PIEZA 2")` | interno de diseño contra el que se compara esa pieza |
| `=MEDIDO(3)` | interno medido en la pieza activa |
| `=DESV(3)` | medido − diseño; + es más abierto |
| `=SECCION("Zona A")` | la suma de esa sección |
| `=PAR("Entrada-salida")` | la medida de ese par de caras |
| `=PESO()` `=LARGO()` `=TOLANG()` | peso, largo de corte y tolerancia |

Se puede agregar el nombre de una barra: `=INTERNO(3;"PIEZA 2")`. Si falta la medida sale
`#N/D`, nunca un cero.

Los argumentos se separan con `;`. La coma es decimal: `=MAX(90,91)` es un solo número (90,91),
y la hoja lo avisa al escribirlo.

Una barra con otra cantidad de dobleces que la de referencia no da cifra en secciones ni pares:
sus números de doblez ya no señalan los mismos dobleces, y el programa lo dice.

**Guía rellenable:** marque las celdas que se llenan, active «Solo entradas» y el resto queda
protegido. «Guardar guía» la deja en un archivo para usarla con otra pieza. Hay cuatro
plantillas: chequeo, lote de 5, arranque de turno y costo.

## Orden libre
El botón «Orden» de la tira superior está siempre a la vista.

- **De la barra:** el orden físico, como siempre.
- **Libre:** arrastre las filas por el asa ⠿ (o Alt+↑/↓), o agrúpelas por plano y canto o por
  sección. Es solo visual: cada doblez conserva su número y ningún cálculo cambia.

Si quiere que el orden cambie la pieza de verdad, «Aplicar este orden a la geometría» crea un
modelo nuevo. El original queda igual.

## Material, extremos y marcas
- **Material:** 20 de ejemplo y los suyos propios. Los valores de ejemplo son **orientativos**;
  cuando tenga su aleación, duplique uno y corrija los números.
- **Sección:** área, inercias, módulos, peso por metro, superficie para pintura, resistencia
  eléctrica y dilatación.
- **Plan de corte:** cuántas piezas salen por barra de almacén y cuánto sobra.
- **Extremos:** recto, inglete, redondeado o a medida. El material extra se muestra aparte y no
  altera el largo de la pieza.
- **Marcas:** barrenos, soldaduras, mordazas y etiquetas, dibujados en el 3D. Avisa si uno cae
  en un doblez o cerca del borde.

## Tablas y teclado
Todas las tablas se recorren con flechas, Tab y Enter. Escribir reemplaza, F2 edita, Esc
cancela, Supr borra. Se copian y pegan rangos desde y hacia Excel, y un pegado entero es un
solo paso de deshacer.

## Cálculos y convivencia
- **Recuperación elástica estimada** a partir de la sección y el material, y ajuste con sus piezas.
- **Radio mínimo para barra maciza**, como aviso. El valor 2 es provisional.
- **«Compensar solo el resto»:** corrige lo que el pandeo no explica.
- El mapa de cercanía y las flechas de desviación quedaban fuera de lugar en algunos casos
  (hasta 47 mm en las pruebas). Ya siguen a la barra que se ve, también con peso, pines y pandeo.
- La tarjeta del modelo, la barra de estado, la pestaña de puntos y el reporte dan la misma cifra.

## Teléfono y pantallas chicas
- Con el teclado abierto, un toque en un botón podía caer en otro sitio porque el 3D reaparecía
  a medio toque («Agregar» en Lecturas no hacía nada). Corregido para todos los botones.
- Teléfono acostado: el 3D y el panel van lado a lado, y la hoja usa todo el alto.
- A 1024 px de ancho el panel derecho ya no se corta.
- En «Caras y planos» también se toca la pieza medida. Las caras, secciones y barrenos se ven
  aunque el mapa de cercanía esté encendido.
- En la hoja, Esc y luego Tab sale de ella con el teclado.

## Consumo
Con la pieza quieta, el 3D ya no dibuja: pasó de 60 fotogramas por segundo a 0. Mover la
exageración redibuja solo las flechas.

## Qué se guarda
Todo lo anterior viaja en el JSON: secciones, pares, operaciones, orden, lecturas, tolerancias,
hojas, materiales propios, extremos, marcas y plan de corte. También cómo estaba puesta la
vista (colores, capas, cercanía). Los archivos viejos abren igual. Todo se puede deshacer,
menos los cambios de vista.

## En pausa o pendiente
- **Medir por puntos:** en pausa, porque no hay referencia del 0.
- **Aleaciones reales y radio mínimo:** faltan sus datos; hay valores de manual.
- **Android real:** probado en un teléfono simulado, no en el Samsung.
- **Inglés y alemán:** no los ha revisado un nativo.

## Ideas para después
1. **Aprender de lo compensado:** guardar cada corrección con su resultado y ajustar la ganancia
   de cada doblez con sus propios datos. Es lo que más piezas de prueba puede ahorrar.
2. **Plan de medición corto:** con las palancas ya calculadas, decir qué tres o cuatro ángulos
   medir para vigilar la pieza en vez de todos.
3. **Alarma de deriva** en el lote, antes de salir de tolerancia.
4. **Modo operador:** una pantalla con solo la guía rellenable y un «pasa / no pasa» grande.
5. **Etiqueta con código QR** por pieza que abra su guía, sin internet.
