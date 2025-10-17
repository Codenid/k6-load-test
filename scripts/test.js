import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';
import { Trend } from 'k6/metrics';

// ENV config
const TARGET = __ENV.TARGET_URL || 'http://172.17.0.1:7000/publicar';
const MODE = __ENV.MODE || 'arrival'; // vus | ramp | arrival | iterations
const VUS = Number(__ENV.VUS || 50);
const DURATION = __ENV.DURATION || '60s';
const ITERATIONS = Number(__ENV.ITERATIONS || 1000);
const ARRIVAL_RATE = Number(__ENV.ARRIVAL_RATE || 100);

// CSV load once
const csv = new SharedArray('requests', function () {
  return open('/data/requests.csv')
    .split('\n')
    .slice(1)
    .filter(line => line.trim().length > 0)
    .map(line => {
      // split keeping quoted commas
      const cols = line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
      return {
        idSolicitud: cols[0],
        tipoReclamo: cols[1],
        tarjeta_masc: cols[2],
        fecha_operacion: cols[3],
        monto: Number(cols[4]),
        moneda: cols[5],
        comercio: cols[6],
        codAut: cols[7],
        descripcion: cols[8],
        evidencia_url: cols[9],
        cliente_id: cols[10],
        cliente_nombre: cols[11],
        contacto_email: cols[12],
        contacto_tel: cols[13],
        metadata_json: cols[14] || '{}'
      };
    });
});

const latencyTrend = new Trend('latency_trend');

export let options = (function () {
  if (MODE === 'vus') {
    return { vus: VUS, duration: DURATION, thresholds: { http_req_duration: ['p(95)<2000'] } };
  } else if (MODE === 'ramp') {
    return {
      stages: [
        { duration: '15s', target: Math.floor(VUS / 3) },
        { duration: '30s', target: Math.floor((VUS / 3) * 2) },
        { duration: '45s', target: VUS }
      ],
      thresholds: { http_req_duration: ['p(95)<2000'] }
    };
  } else if (MODE === 'arrival') {
    return {
      scenarios: {
        constant_arrivals: {
          executor: 'constant-arrival-rate',
          rate: ARRIVAL_RATE,
          timeUnit: '1s',
          duration: DURATION,
          preAllocatedVUs: Math.max(50, Math.min(200, ARRIVAL_RATE)),
          maxVUs: 1000
        }
      },
      thresholds: { http_req_duration: ['p(95)<2000'] }
    };
  } else {
    return { iterations: ITERATIONS, vus: Math.min(50, ITERATIONS) };
  }
})();

function randomFrom(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

export default function () {
  const row = randomFrom(csv);

  const idSolicitud = `${row.idSolicitud}-${__VU}-${__ITER}-${Date.now()}`;

  const body = {
    idSolicitud: idSolicitud,
    caso: {
      tipoReclamo: row.tipoReclamo,
      tarjeta: {
        enmascarada: row.tarjeta_masc,
        tipo: (row.tarjeta_masc && row.tarjeta_masc.startsWith('4')) ? 'visa' : 'otros'
      },
      operacion: {
        fecha: row.fecha_operacion,
        monto: row.monto,
        moneda: row.moneda,
        comercio: row.comercio,
        codigoAutorizacion: row.codAut
      },
      descripcion: row.descripcion,
      evidencias: [
        { tipo: 'imagen', url: row.evidencia_url }
      ],
      cliente: {
        id: row.cliente_id,
        nombre: row.cliente_nombre,
        contacto: {
          email: row.contacto_email,
          telefono: row.contacto_tel
        }
      },
      metadata: JSON.parse(row.metadata_json || "{}"),
      flags: {
        posibleFraude: row.tipoReclamo.toLowerCase().includes('fraude') || row.tipoReclamo.toLowerCase().includes('clonacion'),
        requiereInvestigacion: true
      }
    },
    origen: 'k6-load-test',
    timestamp: new Date().toISOString()
  };

  const headers = { 'Content-Type': 'application/json' };
  const res = http.post(TARGET, JSON.stringify(body), { headers });

  check(res, {
    'status is 2xx/3xx': (r) => r.status >= 200 && r.status < 400,
  });

  latencyTrend.add(res.timings.duration);

  if (MODE !== 'arrival') {
    sleep(Math.random() * 1.2);
  }
}
