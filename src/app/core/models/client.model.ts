import { ApiCliente, ApiClienteInput } from './api.model';

export interface Client {
  id: number;
  name: string;
  cedula: string;
  email: string;
  phone: string;
  address: string;
  modifiedAt?: number;
  operacionLocal?: string;
  revisionLocal?: string;
  syncLocal?: boolean;
}

/** Datos del formulario de cliente (sin id, lo asigna el backend). */
export type ClientFormData = Omit<Client, 'id' | 'modifiedAt'>;

export function mapClient(api: ApiCliente): Client {
  return {
    id: api.id_cliente,
    name: api.nombre_completo,
    cedula: api.cedula,
    email: api.correo ?? '',
    phone: api.telefono ?? '',
    address: api.direccion ?? '',
    modifiedAt: Number(api.modificacion_us ?? 0) || 0,
  };
}

export function toApiClient(data: ClientFormData): ApiClienteInput {
  return {
    nombre_completo: data.name.trim(),
    cedula: data.cedula.trim(),
    // Correo y dirección son opcionales: vacíos se envían como null.
    correo: data.email.trim() || null,
    telefono: data.phone.trim(),
    direccion: data.address.trim() || null,
  };
}
