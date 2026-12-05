# Finanzas personales (PWA + Supabase)

App web instalable en el celular para registrar ingresos, gastos y transferencias, ver saldos por cuenta e importar estados de cuenta en CSV. Los datos viven en PostgreSQL (Supabase), con login y Row Level Security.

```
supabase/schema.sql    tablas, RLS, vistas y datos iniciales
supabase/migracion_v2.sql  solo si corriste la PRIMERA versión del schema
supabase/migracion_v3.sql  solo si corriste la segunda (metas, tasas de rendimiento)
docs/                  la app (HTML + JS sin build); se llama docs/ para GitHub Pages
  config.js            URL y llave de tu proyecto Supabase
  app.js               lógica de la interfaz
  csv.js               parseo de CSV, montos, fechas y reglas (con pruebas)
  finanzas.js          rendimiento, metas, MSI y crédito (con pruebas)
  charts.js            gráficas SVG sin dependencias
  sw.js, manifest      lo que la hace instalable
tests/test_csv.mjs     pruebas de csv.js
```

## Puesta en marcha (unos 20 minutos)

1. **Crea el proyecto** en supabase.com (plan gratuito). Elige la región más cercana a México que te ofrezca.
2. **Crea la base de datos**: abre el *SQL Editor*, pega todo `supabase/schema.sql` y ejecútalo.
3. **Conecta la app**: en la configuración de API del proyecto copia la *Project URL* y la *publishable key* (en proyectos viejos se llama *anon key*) dentro de `docs/config.js`.
4. **Pruébala en tu compu**:
   ```bash
   cd docs
   python -m http.server 8000
   ```
   Abre http://localhost:8000, pulsa *Crear cuenta* y confirma el correo que te llega.
5. **Cierra el registro**: en la configuración de *Authentication* de Supabase desactiva la opción que permite que se registren usuarios nuevos. Así nadie más puede crear cuenta en tu app.
6. **Publícala** (necesita HTTPS para instalarse): sube el repo a GitHub y en *Settings > Pages* elige la rama `main` y la carpeta `/docs`. Luego, en *Authentication > URL Configuration* de Supabase pon esa URL como *Site URL*.
7. **Instálala en el celular**:
   - Android (Chrome): abre la URL, menú de tres puntos y *Instalar app* o *Agregar a pantalla principal*.
   - iPhone (Safari): botón Compartir y *Agregar a inicio*.

## Qué significa cada número

- **Disponible hoy**: saldo de débito y efectivo menos lo que debes en tarjetas. No incluye ahorro ni inversión, a propósito.
- **Balance del mes**: ingresos menos gastos del mes elegido. Las transferencias no cuentan.
- **Tasa de ahorro**: balance entre ingresos.
- **Meta de ahorro**: lo que *apartaste* (transferencias de débito/efectivo hacia cuentas de Ahorro o Inversión) menos lo que sacaste de ahí. Que te sobre dinero no es lo mismo que apartarlo.
- **Proyección**: gastos fijos del mes más los variables al ritmo diario actual. Marca bien tus categorías fijas en Ajustes.

## Metas, simulador y rendimiento

- **Metas**: cada meta tiene objetivo, fecha opcional y la cuenta donde vive el dinero. Los aportes son transferencias hacia esa cuenta marcadas con la meta. La app calcula cuánto apartar al mes para llegar a la fecha (contando el rendimiento) y cuándo llegas a tu ritmo real de los últimos 3 meses. Si tus metas suman más dinero del que hay en la cuenta, te avisa.
- **Simulador de compra**: compara juntar y pagar de contado, meses sin intereses (con la ganancia de dejar el dinero en la cajita mientras pagas y el posible sobreprecio a meses) y meses con intereses (tasa mensual = anual/12, con IVA del 16% sobre intereses).
- **Rendimiento**: usa la tasa y el tope de cada cuenta, con capitalización diaria. Plantillas de Nu a diciembre de 2026: Cajita Turbo 13% hasta $25,000 (exige una compra al mes con tarjeta Nu), Cajita 24/7 6.25%, congelada a 180 días 6.55%. Los cálculos son antes de impuestos y suponen tasas constantes.

## Cómo usarla bien

- **Cuentas**: crea una por cada lugar donde tienes dinero o deuda (Nu, Plata, efectivo). En tarjetas de crédito pon el saldo inicial en **negativo** (lo que debes); así el patrimonio neto sale correcto.
- **Pagar la tarjeta** es una *transferencia* de tu cuenta de débito a la de crédito, no un gasto. Si lo registras como gasto, cuentas dos veces lo que compraste.
- **Importar CSV**: elige la cuenta, sube el archivo e indica qué columna es la fecha, la descripción y el monto (o cargo y abono). La vista previa te dice cuántas filas se leyeron y cuáles se ignoraron. Reimportar el mismo archivo no duplica movimientos.
- **Reglas**: cada vez que corrijas una categoría a mano, piensa si merece una regla (`UBER` a Transporte, `OXXO` a Comida). Mientras más reglas, menos captura.

## Seguridad

- La publishable/anon key es pública por diseño. Lo que protege tus datos son las políticas RLS del schema: cada usuario solo puede leer y escribir sus filas, y las llaves foráneas compuestas impiden ligar un movimiento a una cuenta ajena.
- **Nunca** pongas la *service_role / secret key* en el frontend ni en el repo.
- No guardes números de tarjeta ni CLABE completos; basta con un nombre como "Nu" o "Plata 4417".

## Limitaciones conocidas (v1)

- Sin captura offline: la app abre sin red, pero guardar requiere conexión.
- Las fechas tipo `04/12/2026` se leen como día/mes (formato mexicano).
- La proyección del mes es lineal (gasto a la fecha / día x días del mes). Al inicio del mes es muy ruidosa y no considera gastos fijos como la renta.
- Se probó el parseo con pruebas automáticas y el SQL con un parser de PostgreSQL, pero no contra un proyecto de Supabase en vivo: si algo falla en el paso 2 o 4, revisa el mensaje de error.

## Analizar tus datos con Python

En la configuración de base de datos de Supabase copia la *connection string* y:

```python
import pandas as pd
from sqlalchemy import create_engine

engine = create_engine("postgresql://...")   # tu connection string; no la subas al repo
df = pd.read_sql("select * from v_resumen_mensual order by mes", engine)
```

Siguientes pasos con sentido para portafolio: un clasificador de categorías entrenado con tus movimientos ya etiquetados (TF-IDF + regresión logística sobre la descripción) y una proyección de gasto mensual que separe gastos fijos de variables.

## Pruebas

```bash
echo '{"type":"module"}' > docs/package.json && node tests/test_csv.mjs && node tests/test_finanzas.mjs; rm docs/package.json
```
