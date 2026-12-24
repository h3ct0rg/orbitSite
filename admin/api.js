// Cliente de la API del panel.
export class ApiError extends Error {
  constructor(status, data) {
    super(data?.error || 'network');
    this.status = status;
    this.data = data ?? {};
  }

  /** Mensaje en lenguaje llano para mostrar al propietario. */
  get userMessage() {
    if (this.status === 0) return 'No hay conexión con el servidor. Inténtalo de nuevo en unos segundos.';
    if (this.status === 429) return 'Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.';
    if (this.status === 404) return 'Esta consulta ya no existe.';
    return 'Algo no salió bien en el servidor. Inténtalo de nuevo.';
  }
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(`/admin/api${path}`, {
      method,
      signal,
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0);
  }
  if (res.status === 401) {
    location.reload(); // la sesión terminó: el servidor mostrará la página de entrada
    return new Promise(() => {});
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new ApiError(res.status, data);
  return data;
}
