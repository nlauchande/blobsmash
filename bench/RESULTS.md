<!-- Written by bench/report.ts from bench/results/. Don't edit it by hand. -->
# Blobsmash's engine on the H2O.ai db-benchmark

**What this measures.** SQL on Blobsmash's query engine in a browser tab, against pandas and
Polars running natively on the same machine. Blobsmash has no groupby screen: these are not
things you can click on the site today. The engine is DuckDB compiled to WebAssembly, set up
exactly as the site sets it up. This is not an official db-benchmark result.

## What the numbers say

Each line below is about the second time a question was asked. The "times" figures are geometric
means over the questions both engines finished.

- **groupby, 1e7 rows:** Blobsmash finished all 10 questions. It:
  - was **1.5 times as fast** as pandas; faster on 7 of 10, and by question its time was 0.17 to 1.77 times the other's
  - took **1.2 times as long** as Polars, 1 thread; faster on 4 of 10, and by question its time was 0.51 to 3.52 times the other's
  - took **3.1 times as long** as Polars; faster on 0 of 10, and by question its time was 1.14 to 7.36 times the other's
  - took **1.2 times as long** as DuckDB, 1 thread; faster on 2 of 10, and by question its time was 0.84 to 1.64 times the other's
- **join, 1e7 rows:** Blobsmash **failed 1 of 5 questions** (big inner on int): see [Failures](#failures). On the ones it finished, it:
  - took **2.4 times as long** as pandas; faster on 1 of 4, and by question its time was 0.60 to 4.02 times the other's
  - took **1.4 times as long** as Polars, 1 thread; faster on 0 of 4, and by question its time was 1.11 to 1.61 times the other's
  - took **3.8 times as long** as Polars; faster on 0 of 4, and by question its time was 3.13 to 4.79 times the other's
  - took **1.1 times as long** as DuckDB, 1 thread; faster on 1 of 4, and by question its time was 0.85 to 1.21 times the other's

Blobsmash runs on one thread. "Polars" is Polars as people get it, with 4 threads on this machine.
"DuckDB, 1 thread" is the same version of the engine Blobsmash uses, running natively, so that
line compares the engine with itself, in a browser tab and out of it.

**Read small differences as no difference.** This is a shared virtual machine, and the slowest of a question's
3 runs typically took 1.29 times as long as its fastest in groupby, 1.21 in join (1e7 rows, second time).

![groupby at 1e7 rows, on a log scale. The same numbers are in the tables below.](results/groupby-1e7.svg)

![join at 1e7 rows, on a log scale. The same numbers are in the tables below.](results/join-1e7.svg)

## Ratios

Blobsmash's time divided by the other engine's: **above 1, Blobsmash is slower**. Geometric mean
over the questions both finished, then on how many of those Blobsmash was faster.

|  | pandas | Polars | Polars, 1 thread | DuckDB | DuckDB, 1 thread |
| --- | --: | --: | --: | --: | --: |
| groupby 1e7, second time | 0.66 (7 of 10) | 3.11 (0 of 10) | 1.18 (4 of 10) | 2.77 (0 of 10) | 1.18 (2 of 10) |
| groupby 1e7, first time | 0.66 (5 of 10) | 2.79 (1 of 10) | 1.06 (4 of 10) | 2.59 (0 of 10) | 1.16 (2 of 10) |
| join 1e7, second time | 2.39 (1 of 4) | 3.84 (0 of 4) | 1.36 (0 of 4) | 3.73 (0 of 4) | 1.05 (1 of 4) |
| join 1e7, first time | 2.42 (1 of 4) | 2.45 (1 of 4) | 1.02 (2 of 4) | 3.98 (0 of 4) | 1.09 (1 of 4) |
| groupby 1e6, second time | 0.84 (3 of 10) | 2.83 (1 of 10) | 1.61 (1 of 10) | 2.37 (0 of 10) | 1.50 (0 of 10) |
| groupby 1e6, first time | 0.79 (3 of 10) | 2.84 (0 of 10) | 1.68 (1 of 10) | 2.46 (0 of 10) | 1.57 (0 of 10) |
| join 1e6, second time | 2.31 (1 of 5) | 3.39 (0 of 5) | 1.81 (0 of 5) | 2.92 (0 of 5) | 1.02 (3 of 5) |
| join 1e6, first time | 2.41 (1 of 5) | 2.55 (1 of 5) | 1.42 (1 of 5) | 3.14 (0 of 5) | 1.08 (1 of 5) |

## Timings

### groupby, 1e7 rows

**Second time**, in seconds: median (lowest–highest)

| Question | Blobsmash | pandas | Polars | Polars, 1 thread | DuckDB | DuckDB, 1 thread |
| --- | --: | --: | --: | --: | --: | --: |
| sum v1 by id1 | 0.314 (0.214–0.357) | 0.177 (0.174–0.181) | 0.043 (0.041–0.047) | 0.089 (0.086–0.141) | 0.078 (0.067–0.086) | 0.192 (0.187–0.193) |
| sum v1 by id1:id2 | 0.429 (0.376–0.573) | 0.412 (0.390–0.439) | 0.085 (0.070–0.086) | 0.153 (0.150–0.193) | 0.139 (0.121–0.156) | 0.387 (0.379–0.392) |
| sum v1 mean v3 by id3 | 0.671 (0.602–0.741) | 0.534 (0.484–0.617) | 0.338 (0.309–0.371) | 0.761 (0.636–1.25) | 0.246 (0.198–0.270) | 0.451 (0.402–0.468) |
| mean v1:v3 by id4 | 0.143 (0.135–0.179) | 0.317 (0.251–0.362) | 0.050 (0.050–0.057) | 0.135 (0.115–0.176) | 0.033 (0.027–0.034) | 0.100 (0.087–0.110) |
| sum v1:v3 by id6 | 0.406 (0.352–0.434) | 0.508 (0.395–0.561) | 0.115 (0.111–0.138) | 0.303 (0.238–0.392) | 0.199 (0.171–0.218) | 0.321 (0.307–0.321) |
| median v3 sd v3 by id4 id5 | 0.599 (0.580–0.607) | 0.621 (0.611–0.651) | 0.296 (0.253–0.318) | 1.05 (0.817–1.14) | 0.278 (0.226–0.289) | 0.679 (0.552–0.847) |
| max v1 - min v2 by id3 | 0.575 (0.575–0.594) | 0.647 (0.467–0.820) | 0.264 (0.263–0.366) | 1.12 (0.651–2.57) | 0.222 (0.194–0.266) | 0.558 (0.395–0.700) |
| largest two v3 by id6 | 0.556 (0.522–0.764) | 2.78 (2.41–3.11) | 0.489 (0.473–0.616) | 0.870 (0.626–0.881) | 0.323 (0.265–0.363) | 0.446 (0.311–0.538) |
| regression v1 v2 by id2 id4 | 0.429 (0.407–0.483) | 2.55 (2.41–3.38) | 0.094 (0.090–0.103) | 0.216 (0.200–0.314) | 0.152 (0.119–0.172) | 0.373 (0.340–0.393) |
| sum v3 count by id1:id6 | 3.48 (3.48–3.57) | 5.23 (4.19–5.79) | 0.704 (0.673–0.807) | 3.07 (1.98–3.75) | 1.05 (1.00–1.08) | 4.13 (3.50–4.66) |

**First time**, in seconds: median (lowest–highest)

| Question | Blobsmash | pandas | Polars | Polars, 1 thread | DuckDB | DuckDB, 1 thread |
| --- | --: | --: | --: | --: | --: | --: |
| sum v1 by id1 | 0.242 (0.214–0.347) | 0.185 (0.164–0.193) | 0.046 (0.039–0.047) | 0.091 (0.086–0.094) | 0.078 (0.072–0.081) | 0.189 (0.186–0.194) |
| sum v1 by id1:id2 | 0.442 (0.397–0.450) | 0.427 (0.390–0.448) | 0.090 (0.073–0.091) | 0.158 (0.153–0.204) | 0.145 (0.121–0.148) | 0.390 (0.382–0.392) |
| sum v1 mean v3 by id3 | 0.606 (0.602–0.724) | 0.503 (0.395–0.536) | 0.345 (0.300–0.369) | 1.20 (0.700–1.59) | 0.237 (0.204–0.248) | 0.445 (0.415–0.466) |
| mean v1:v3 by id4 | 0.139 (0.136–0.170) | 0.268 (0.254–0.361) | 0.052 (0.049–0.054) | 0.129 (0.114–0.178) | 0.033 (0.028–0.034) | 0.100 (0.088–0.105) |
| sum v1:v3 by id6 | 0.378 (0.347–0.387) | 0.569 (0.530–0.572) | 0.119 (0.116–0.124) | 0.302 (0.242–0.443) | 0.201 (0.170–0.207) | 0.309 (0.268–0.343) |
| median v3 sd v3 by id4 id5 | 0.616 (0.605–0.693) | 0.607 (0.578–0.648) | 0.345 (0.333–0.378) | 1.02 (0.829–1.09) | 0.292 (0.244–0.299) | 0.674 (0.609–0.725) |
| max v1 - min v2 by id3 | 0.590 (0.574–0.817) | 0.529 (0.471–0.663) | 0.306 (0.290–0.348) | 1.27 (0.673–1.79) | 0.275 (0.200–0.276) | 0.508 (0.386–0.642) |
| largest two v3 by id6 | 0.473 (0.445–0.874) | 2.57 (2.47–3.37) | 0.486 (0.451–0.650) | 0.876 (0.621–0.919) | 0.289 (0.280–0.338) | 0.410 (0.324–0.488) |
| regression v1 v2 by id2 id4 | 0.428 (0.426–0.496) | 2.80 (2.56–3.37) | 0.100 (0.093–0.105) | 0.236 (0.198–0.332) | 0.154 (0.124–0.168) | 0.400 (0.361–0.534) |
| sum v3 count by id1:id6 | 3.77 (3.61–4.85) | 4.47 (4.27–5.22) | 0.724 (0.707–0.838) | 2.94 (2.07–3.27) | 1.08 (0.892–1.10) | 3.86 (3.54–4.25) |

### join, 1e7 rows

**Second time**, in seconds: median (lowest–highest)

| Question | Blobsmash | pandas | Polars | Polars, 1 thread | DuckDB | DuckDB, 1 thread |
| --- | --: | --: | --: | --: | --: | --: |
| small inner on int | 2.46 (2.01–2.63) | 0.635 (0.581–0.682) | 0.697 (0.529–0.835) | 1.91 (1.71–2.03) | 0.530 (0.503–0.587) | 2.15 (1.98–2.50) |
| medium inner on int | 3.08 (2.65–3.82) | 0.878 (0.677–1.06) | 0.644 (0.578–0.730) | 1.92 (1.86–2.97) | 0.744 (0.726–0.758) | 2.54 (2.53–2.81) |
| medium outer on int | 3.24 (2.78–3.38) | 0.805 (0.568–0.816) | 0.788 (0.636–0.915) | 2.19 (1.91–2.32) | 0.980 (0.911–1.02) | 3.11 (2.93–3.83) |
| medium inner on factor | 2.58 (2.36–2.69) | 4.33 (3.34–4.35) | 0.824 (0.768–0.899) | 2.32 (2.25–2.62) | 0.845 (0.787–0.848) | 3.02 (2.59–3.14) |
| big inner on int | **failed** in 3 of 3 | 3.08 (2.96–3.63) | 2.18 (2.14–2.56) | 6.45 (6.42–8.76) | 1.71 (1.70–1.87) | 5.66 (5.59–10.16) |

**First time**, in seconds: median (lowest–highest)

| Question | Blobsmash | pandas | Polars | Polars, 1 thread | DuckDB | DuckDB, 1 thread |
| --- | --: | --: | --: | --: | --: | --: |
| small inner on int | 2.81 (2.57–2.82) | 0.687 (0.591–0.727) | 4.46 (4.18–5.32) | 4.88 (3.72–5.95) | 0.544 (0.510–0.569) | 2.28 (2.00–2.48) |
| medium inner on int | 2.81 (2.75–4.30) | 1.05 (0.720–1.06) | 0.731 (0.513–0.785) | 2.31 (2.12–2.35) | 0.718 (0.660–0.726) | 2.59 (2.55–3.53) |
| medium outer on int | 3.47 (3.09–3.63) | 0.703 (0.583–0.785) | 0.704 (0.637–0.855) | 1.98 (1.93–2.16) | 0.905 (0.867–0.915) | 3.10 (3.03–3.31) |
| medium inner on factor | 2.54 (2.29–2.74) | 3.96 (3.29–5.07) | 0.845 (0.680–0.940) | 2.93 (2.04–3.71) | 0.780 (0.773–0.846) | 2.64 (2.61–3.58) |
| big inner on int | **failed** in 3 of 3 | 3.36 (3.13–3.63) | 2.60 (2.38–2.64) | 7.12 (6.43–7.36) | 1.69 (1.67–1.71) | 6.43 (5.63–7.11) |

### groupby, 1e6 rows

**Second time**, in seconds: median (lowest–highest)

| Question | Blobsmash | pandas | Polars | Polars, 1 thread | DuckDB | DuckDB, 1 thread |
| --- | --: | --: | --: | --: | --: | --: |
| sum v1 by id1 | 0.035 (0.029–0.045) | 0.020 (0.017–0.023) | 0.007 (0.005–0.007) | 0.012 (0.011–0.014) | 0.016 (0.012–0.017) | 0.023 (0.022–0.026) |
| sum v1 by id1:id2 | 0.060 (0.047–0.073) | 0.045 (0.045–0.048) | 0.019 (0.014–0.021) | 0.026 (0.023–0.028) | 0.026 (0.019–0.027) | 0.048 (0.044–0.052) |
| sum v1 mean v3 by id3 | 0.057 (0.049–0.071) | 0.025 (0.024–0.028) | 0.038 (0.025–0.040) | 0.034 (0.030–0.039) | 0.016 (0.016–0.023) | 0.032 (0.029–0.037) |
| mean v1:v3 by id4 | 0.019 (0.019–0.021) | 0.031 (0.028–0.031) | 0.010 (0.010–0.013) | 0.018 (0.016–0.018) | 0.005 (0.005–0.012) | 0.012 (0.010–0.013) |
| sum v1:v3 by id6 | 0.030 (0.027–0.034) | 0.029 (0.029–0.030) | 0.014 (0.011–0.017) | 0.026 (0.025–0.026) | 0.016 (0.014–0.021) | 0.019 (0.018–0.022) |
| median v3 sd v3 by id4 id5 | 0.087 (0.082–0.101) | 0.060 (0.056–0.077) | 0.032 (0.030–0.039) | 0.072 (0.070–0.085) | 0.059 (0.050–0.067) | 0.074 (0.073–0.076) |
| max v1 - min v2 by id3 | 0.060 (0.056–0.074) | 0.029 (0.024–0.039) | 0.011 (0.011–0.017) | 0.032 (0.025–0.034) | 0.022 (0.016–0.023) | 0.030 (0.029–0.040) |
| largest two v3 by id6 | 0.032 (0.030–0.035) | 0.121 (0.115–0.173) | 0.035 (0.032–0.046) | 0.048 (0.047–0.054) | 0.020 (0.016–0.021) | 0.023 (0.019–0.024) |
| regression v1 v2 by id2 id4 | 0.077 (0.057–0.089) | 1.73 (1.53–1.85) | 0.020 (0.018–0.022) | 0.031 (0.028–0.036) | 0.031 (0.020–0.032) | 0.040 (0.039–0.043) |
| sum v3 count by id1:id6 | 0.372 (0.334–0.373) | 0.260 (0.235–0.275) | 0.056 (0.039–0.078) | 0.164 (0.119–0.172) | 0.137 (0.094–0.139) | 0.320 (0.306–0.342) |

**First time**, in seconds: median (lowest–highest)

| Question | Blobsmash | pandas | Polars | Polars, 1 thread | DuckDB | DuckDB, 1 thread |
| --- | --: | --: | --: | --: | --: | --: |
| sum v1 by id1 | 0.041 (0.039–0.057) | 0.021 (0.020–0.031) | 0.007 (0.006–0.008) | 0.013 (0.013–0.015) | 0.014 (0.013–0.017) | 0.024 (0.023–0.026) |
| sum v1 by id1:id2 | 0.056 (0.054–0.077) | 0.053 (0.047–0.072) | 0.016 (0.015–0.020) | 0.027 (0.022–0.030) | 0.027 (0.020–0.029) | 0.044 (0.042–0.045) |
| sum v1 mean v3 by id3 | 0.053 (0.050–0.058) | 0.027 (0.025–0.041) | 0.025 (0.016–0.026) | 0.027 (0.024–0.030) | 0.020 (0.017–0.025) | 0.033 (0.031–0.036) |
| mean v1:v3 by id4 | 0.024 (0.023–0.026) | 0.030 (0.025–0.031) | 0.014 (0.013–0.014) | 0.018 (0.017–0.019) | 0.006 (0.005–0.009) | 0.012 (0.011–0.014) |
| sum v1:v3 by id6 | 0.037 (0.031–0.043) | 0.032 (0.029–0.035) | 0.012 (0.011–0.016) | 0.030 (0.020–0.032) | 0.017 (0.014–0.031) | 0.023 (0.018–0.024) |
| median v3 sd v3 by id4 id5 | 0.090 (0.087–0.111) | 0.082 (0.063–0.087) | 0.033 (0.032–0.047) | 0.088 (0.085–0.098) | 0.056 (0.055–0.058) | 0.074 (0.069–0.079) |
| max v1 - min v2 by id3 | 0.054 (0.053–0.075) | 0.038 (0.026–0.052) | 0.017 (0.011–0.018) | 0.027 (0.026–0.047) | 0.022 (0.017–0.025) | 0.030 (0.030–0.030) |
| largest two v3 by id6 | 0.039 (0.034–0.051) | 0.144 (0.123–0.169) | 0.036 (0.033–0.039) | 0.045 (0.044–0.057) | 0.019 (0.015–0.019) | 0.020 (0.020–0.022) |
| regression v1 v2 by id2 id4 | 0.064 (0.060–0.068) | 1.67 (1.47–2.09) | 0.029 (0.020–0.038) | 0.034 (0.034–0.044) | 0.027 (0.020–0.030) | 0.040 (0.039–0.042) |
| sum v3 count by id1:id6 | 0.396 (0.380–0.524) | 0.257 (0.255–0.262) | 0.057 (0.048–0.059) | 0.158 (0.151–0.227) | 0.139 (0.101–0.145) | 0.327 (0.302–0.337) |

### join, 1e6 rows

The reference has no join data this small. Here its small table keeps 10 rows (it would have 1), so this size is ours.

**Second time**, in seconds: median (lowest–highest)

| Question | Blobsmash | pandas | Polars | Polars, 1 thread | DuckDB | DuckDB, 1 thread |
| --- | --: | --: | --: | --: | --: | --: |
| small inner on int | 0.218 (0.210–0.268) | 0.060 (0.053–0.072) | 0.076 (0.060–0.080) | 0.118 (0.116–0.236) | 0.067 (0.052–0.072) | 0.222 (0.197–0.242) |
| medium inner on int | 0.269 (0.249–0.364) | 0.072 (0.065–0.098) | 0.069 (0.049–0.071) | 0.125 (0.122–0.134) | 0.085 (0.071–0.090) | 0.242 (0.234–0.348) |
| medium outer on int | 0.275 (0.275–0.431) | 0.065 (0.064–0.082) | 0.072 (0.053–0.095) | 0.151 (0.128–0.187) | 0.100 (0.083–0.100) | 0.282 (0.281–0.292) |
| medium inner on factor | 0.234 (0.224–0.439) | 0.335 (0.287–0.356) | 0.078 (0.049–0.079) | 0.120 (0.116–0.156) | 0.086 (0.078–0.145) | 0.237 (0.227–0.237) |
| big inner on int | 0.547 (0.519–0.567) | 0.327 (0.276–0.343) | 0.154 (0.115–0.164) | 0.397 (0.351–0.400) | 0.198 (0.177–0.230) | 0.519 (0.498–0.536) |

**First time**, in seconds: median (lowest–highest)

| Question | Blobsmash | pandas | Polars | Polars, 1 thread | DuckDB | DuckDB, 1 thread |
| --- | --: | --: | --: | --: | --: | --: |
| small inner on int | 0.273 (0.271–0.301) | 0.073 (0.056–0.073) | 0.435 (0.409–0.494) | 0.356 (0.282–0.365) | 0.069 (0.065–0.076) | 0.217 (0.195–0.218) |
| medium inner on int | 0.259 (0.256–0.280) | 0.074 (0.065–0.090) | 0.071 (0.050–0.078) | 0.152 (0.119–0.155) | 0.084 (0.077–0.085) | 0.244 (0.236–0.352) |
| medium outer on int | 0.295 (0.284–0.361) | 0.064 (0.058–0.082) | 0.067 (0.048–0.072) | 0.175 (0.123–0.232) | 0.099 (0.091–0.107) | 0.294 (0.272–0.414) |
| medium inner on factor | 0.229 (0.225–0.342) | 0.300 (0.281–0.363) | 0.070 (0.049–0.071) | 0.137 (0.118–0.231) | 0.080 (0.060–0.086) | 0.232 (0.231–0.233) |
| big inner on int | 0.587 (0.584–0.804) | 0.337 (0.311–0.345) | 0.178 (0.174–0.206) | 0.368 (0.367–0.458) | 0.202 (0.177–0.205) | 0.525 (0.485–0.556) |

## Failures

| Where | Runs it failed in | Worked when asked alone | Message |
| --- | --: | --: | --: |
| Blobsmash, join 1e7, big inner on int | 3 of 3 | 0 of 3 | Out of Memory Error: could not allocate block of size 256.0 KiB (3.1 GiB/3.1 GiB used) |

After a failure in Blobsmash the question is asked once more, alone in a new browser, to see if the
questions before it were to blame; that try is never timed. The next question starts in a new browser with the files opened
again. The reference would have lost every later question instead.

## Loading the files

Not part of any timing above. In seconds, from CSV files already in the system's file cache.

| Data | Blobsmash | pandas | Polars | Polars, 1 thread | DuckDB | DuckDB, 1 thread |
| --- | --: | --: | --: | --: | --: | --: |
| groupby 1e7 | 6.00 (5.77–6.03) | 2.01 (2.00–2.29) | 1.37 (1.31–1.48) | 3.90 (3.07–5.86) | 1.35 (1.34–1.57) | 4.05 (3.99–4.20) |
| join 1e7 | 10.92 (10.25–11.84) | 19.28 (17.68–20.68) | 15.32 (12.81–15.91) | 18.79 (18.17–22.47) | 2.40 (2.13–2.47) | 7.62 (6.75–7.95) |
| groupby 1e6 | 0.817 (0.761–0.922) | 0.411 (0.409–0.443) | 0.230 (0.216–0.246) | 0.349 (0.349–0.440) | 0.373 (0.294–0.390) | 0.564 (0.559–0.619) |
| join 1e6 | 1.26 (1.18–1.49) | 1.55 (1.51–1.98) | 1.77 (1.34–1.78) | 1.66 (1.41–1.95) | 0.526 (0.496–0.593) | 0.896 (0.876–1.14) |

Starting Blobsmash's engine in a new browser took another 1.63 s (1.47–1.80),
with the site served from the same machine; over a network the first visit also has to download it.
These columns are not one contest: each engine loads the way the reference (or, for DuckDB,
Blobsmash) does. pandas and Polars also turn text ids into categories here, and Polars writes a
memory-mapped file that its questions then read.

## How it was run

- **Machine:** Intel(R) Xeon(R) Processor @ 2.30GHz, 4 cores, 15.7 GB of memory, no swap, Linux 6.18.44-fc-v5705. A cloud
  virtual machine, not dedicated hardware. Run on 2026-12-23,
  all without a restart of the machine in between.
- **Versions:** Chromium 159.0.8154.112 (headless) with DuckDB-WASM's DuckDB 1.5.4
  (memory limit 3.1 GiB); pandas 3.1.0; Polars 2.1.0; native DuckDB 1.5.4.
- **Questions and data:** from [duckdblabs/db-benchmark](https://github.com/duckdblabs/db-benchmark/tree/8bcbaa3bd952a14a236b2fe42dc3c3aea486c6fd)
  at `8bcbaa3bd9`. pandas and Polars run its code line for line; DuckDB and Blobsmash run its SQL.
  The data is K = 1e2, no missing values, unsorted.
- **Runs:** 72 kept (3 for each engine, task and size), 15 discarded for noise,
  5 excluded. Each is a new process that
  asks every question twice, in order. The
  engines took turns; later the engine, task and size with the fewest kept runs went next.
- **Noise:** a run started only when other programs used under 3.0% of the CPU for 3 seconds, and was
  discarded if they used over 5.0% during it or the host took over 2.0%. In the kept runs the most
  was 5.0% and 1.0%. The one-minute load average at the start of a run was
  0.62 to 2.69; it still counts the run before, which is why the rule uses CPU time instead.
- **Exclusions:** Another job on the same machine ran browsers without waiting its turn. Every run that overlaps one of these times is left out and made again, whatever it measured.
  Times: 06:52:26 to 06:59:30 UTC and 07:25:40 to 07:26:54 UTC, widened by 30 seconds on both sides. Runs removed:
  - Polars, 1 thread, groupby 1e7, started 07:25:10
  - DuckDB, groupby 1e7, started 07:25:37
  - DuckDB, 1 thread, groupby 1e7, started 07:25:51 (also over the noise limit)
  - Blobsmash, groupby 1e7, started 07:26:18 (also over the noise limit)
  - pandas, join 1e7, started 07:26:55
- **Answers:** all 1551 answers were compared, 30 different questions over both sizes. Row and column counts are equal
  and the reference's checksums agree within 0.000001 (relative) between all engines, and at 1e7 rows with
  the answers the reference publishes. Separate untimed runs also compared 179 fingerprints, in which
  every value is weighted by every key of its row (Blobsmash’s failures above are missing there too).

## Where this differs from the reference

- **Hardware.** The reference publishes on much bigger machines. Don't compare these seconds with its page.
- **DuckDB's tables.** The reference gives DuckDB hand-written column types: enums for repeated text
  ids, and in groupby 32-bit numbers. Blobsmash opens a CSV and lets DuckDB work the types out (text, 64-bit numbers), so
  that is what is timed, in the browser and natively. Native DuckDB here is a yardstick for
  the browser, not DuckDB at its best.
- **DuckDB's version.** 1.5.4, to match the one in Blobsmash. The reference has a newer one.
- **What "done" means in the browser.** As the reference does for DuckDB, the answer is written in full to
  a table inside the engine, then its rows are counted. It is not sent to the page or drawn, which would
  take longer. pandas and Polars build the answer in memory as a data frame.
- **Timer.** Inside the page, around the calls, so the wait for the engine's worker counts and the test
  driver doesn't. Browsers round this clock to 0.1 ms.
- **Process.** As in the reference, one process per engine, task and size. Loading is timed apart.
- **Time limit.** 8 minutes a run, where the reference allows 10 at 1e7 rows.
- **The generator.** Ported from R with R's own random numbers and the reference's seed, so the 1e7 data gives the
  reference's published answers.
- **Joins at 1e6 rows** are not in the reference (see above).

Raw runs: [results/runs.jsonl](results/runs.jsonl) and [results/fingerprints.jsonl](results/fingerprints.jsonl).
How to run it yourself: [README.md](README.md).
