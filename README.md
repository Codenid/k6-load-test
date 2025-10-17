# k6-load-test — Simulación de solicitudes a API REST

Este proyecto ejecuta **pruebas de carga** contra tu endpoint:

```
POST http://localhost:7000/publicar
```

mkdir -p results

# Arrival: 100 req/s por 60s
docker compose run --rm \
  -e MODE=arrival \
  -e ARRIVAL_RATE=100 \
  -e DURATION=60s \
  k6

# VUs: 50 por 120s
docker compose run --rm \
  -e MODE=vus -e VUS=50 -e DURATION=120s \
  k6

# Iteraciones: 5000
docker compose run --rm \
  -e MODE=iterations -e ITERATIONS=5000 \
  k6
