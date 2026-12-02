export type RolUsuario = 'admin' | 'almacenero' | 'vendedor'
export type TipoMovimiento = 'ENTRADA' | 'SALIDA' | 'AJUSTE' | 'TRANSFERENCIA'
export type EstadoCompra = 'PENDIENTE' | 'RECIBIDA' | 'CANCELADA'
export type EstadoVenta = 'PENDIENTE' | 'PAGADA' | 'ANULADA' | 'DEVOLUCION_PARCIAL'
export type MetodoPago = 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA' | 'CULQI' | 'OTRO'
export type EstadoPago = 'PENDIENTE' | 'COMPLETADO' | 'FALLIDO' | 'REEMBOLSADO'

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      almacen: {
        Row: {
          activo: boolean
          codigo: string | null
          created_at: string
          direccion: string | null
          es_principal: boolean
          id: string
          negocio_id: string
          nombre: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          codigo?: string | null
          created_at?: string
          direccion?: string | null
          es_principal?: boolean
          id?: string
          negocio_id: string
          nombre: string
          updated_at?: string
        }
        Update: {
          activo?: boolean
          codigo?: string | null
          created_at?: string
          direccion?: string | null
          es_principal?: boolean
          id?: string
          negocio_id?: string
          nombre?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "almacen_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
        ]
      }
      api_key: {
        Row: {
          activo: boolean
          creado_por: string | null
          created_at: string
          id: string
          key_hash: string
          key_prefix: string
          negocio_id: string
          nombre: string
          revoked_at: string | null
          ultimo_uso_at: string | null
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          creado_por?: string | null
          created_at?: string
          id?: string
          key_hash: string
          key_prefix: string
          negocio_id: string
          nombre: string
          revoked_at?: string | null
          ultimo_uso_at?: string | null
        }
        Update: {
          activo?: boolean
          creado_por?: string | null
          created_at?: string
          id?: string
          key_hash?: string
          key_prefix?: string
          negocio_id?: string
          nombre?: string
          revoked_at?: string | null
          ultimo_uso_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "api_key_creado_por_fkey"
            columns: ["creado_por"]
            isOneToOne: false
            referencedRelation: "usuarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "api_key_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
        ]
      }
      auditoria: {
        Row: {
          accion: string
          created_at: string
          datos_anteriores: Json | null
          datos_nuevos: Json | null
          datos_previos: Json | null
          id: string
          negocio_id: string | null
          registro_id: string | null
          tabla: string
          usuario_id: string | null
        }
        ComputedFields: never
        Insert: {
          accion: string
          created_at?: string
          datos_anteriores?: Json | null
          datos_nuevos?: Json | null
          datos_previos?: Json | null
          id?: string
          negocio_id?: string | null
          registro_id?: string | null
          tabla: string
          usuario_id?: string | null
        }
        Update: {
          accion?: string
          created_at?: string
          datos_anteriores?: Json | null
          datos_nuevos?: Json | null
          datos_previos?: Json | null
          id?: string
          negocio_id?: string | null
          registro_id?: string | null
          tabla?: string
          usuario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "auditoria_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auditoria_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuarios"
            referencedColumns: ["id"]
          },
        ]
      }
      categoria: {
        Row: {
          activo: boolean
          created_at: string
          descripcion: string | null
          id: string
          negocio_id: string
          nombre: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          created_at?: string
          descripcion?: string | null
          id?: string
          negocio_id: string
          nombre: string
          updated_at?: string
        }
        Update: {
          activo?: boolean
          created_at?: string
          descripcion?: string | null
          id?: string
          negocio_id?: string
          nombre?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "categoria_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
        ]
      }
      cliente: {
        Row: {
          activo: boolean
          created_at: string
          direccion: string | null
          email: string | null
          id: string
          negocio_id: string
          nombre_o_razon_social: string
          numero_documento: string | null
          telefono: string | null
          tipo_documento: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          created_at?: string
          direccion?: string | null
          email?: string | null
          id?: string
          negocio_id: string
          nombre_o_razon_social: string
          numero_documento?: string | null
          telefono?: string | null
          tipo_documento?: string
        }
        Update: {
          activo?: boolean
          created_at?: string
          direccion?: string | null
          email?: string | null
          id?: string
          negocio_id?: string
          nombre_o_razon_social?: string
          numero_documento?: string | null
          telefono?: string | null
          tipo_documento?: string
        }
        Relationships: [
          {
            foreignKeyName: "cliente_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
        ]
      }
      compra: {
        Row: {
          almacen_destino_id: string
          created_at: string
          estado: Database["public"]["Enums"]["estado_compra"]
          fecha_emision: string
          id: string
          movimiento_id: string | null
          negocio_id: string
          notas: string | null
          numero_comprobante: string
          proveedor_id: string
          total: number
          usuario_id: string
        }
        ComputedFields: never
        Insert: {
          almacen_destino_id: string
          created_at?: string
          estado?: Database["public"]["Enums"]["estado_compra"]
          fecha_emision?: string
          id?: string
          movimiento_id?: string | null
          negocio_id: string
          notas?: string | null
          numero_comprobante: string
          proveedor_id: string
          total?: number
          usuario_id: string
        }
        Update: {
          almacen_destino_id?: string
          created_at?: string
          estado?: Database["public"]["Enums"]["estado_compra"]
          fecha_emision?: string
          id?: string
          movimiento_id?: string | null
          negocio_id?: string
          notas?: string | null
          numero_comprobante?: string
          proveedor_id?: string
          total?: number
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "compra_almacen_destino_id_fkey"
            columns: ["almacen_destino_id"]
            isOneToOne: false
            referencedRelation: "almacen"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_movimiento_id_fkey"
            columns: ["movimiento_id"]
            isOneToOne: false
            referencedRelation: "movimiento_inventario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuarios"
            referencedColumns: ["id"]
          },
        ]
      }
      detalle_compra: {
        Row: {
          cantidad: number
          compra_id: string
          costo_unitario: number
          created_at: string
          id: string
          producto_id: string
          subtotal: number
        }
        ComputedFields: never
        Insert: {
          cantidad: number
          compra_id: string
          costo_unitario: number
          created_at?: string
          id?: string
          producto_id: string
          subtotal: number
        }
        Update: {
          cantidad?: number
          compra_id?: string
          costo_unitario?: number
          created_at?: string
          id?: string
          producto_id?: string
          subtotal?: number
        }
        Relationships: [
          {
            foreignKeyName: "detalle_compra_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "detalle_compra_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "productos"
            referencedColumns: ["id"]
          },
        ]
      }
      detalle_devolucion: {
        Row: {
          cantidad: number
          created_at: string
          detalle_venta_id: string
          devolucion_id: string
          id: string
          precio_unitario: number
          producto_id: string
          subtotal: number
        }
        ComputedFields: never
        Insert: {
          cantidad: number
          created_at?: string
          detalle_venta_id: string
          devolucion_id: string
          id?: string
          precio_unitario: number
          producto_id: string
          subtotal: number
        }
        Update: {
          cantidad?: number
          created_at?: string
          detalle_venta_id?: string
          devolucion_id?: string
          id?: string
          precio_unitario?: number
          producto_id?: string
          subtotal?: number
        }
        Relationships: [
          {
            foreignKeyName: "detalle_devolucion_detalle_venta_id_fkey"
            columns: ["detalle_venta_id"]
            isOneToOne: false
            referencedRelation: "detalle_venta"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "detalle_devolucion_devolucion_id_fkey"
            columns: ["devolucion_id"]
            isOneToOne: false
            referencedRelation: "devolucion"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "detalle_devolucion_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "productos"
            referencedColumns: ["id"]
          },
        ]
      }
      detalle_movimiento: {
        Row: {
          cantidad: number
          costo_unitario: number
          created_at: string
          id: string
          movimiento_id: string
          producto_id: string
        }
        ComputedFields: never
        Insert: {
          cantidad: number
          costo_unitario?: number
          created_at?: string
          id?: string
          movimiento_id: string
          producto_id: string
        }
        Update: {
          cantidad?: number
          costo_unitario?: number
          created_at?: string
          id?: string
          movimiento_id?: string
          producto_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "detalle_movimiento_movimiento_id_fkey"
            columns: ["movimiento_id"]
            isOneToOne: false
            referencedRelation: "movimiento_inventario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "detalle_movimiento_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "productos"
            referencedColumns: ["id"]
          },
        ]
      }
      detalle_venta: {
        Row: {
          cantidad: number
          cantidad_devuelta: number
          created_at: string
          id: string
          precio_unitario: number
          producto_id: string
          subtotal: number
          venta_id: string
        }
        ComputedFields: never
        Insert: {
          cantidad: number
          cantidad_devuelta?: number
          created_at?: string
          id?: string
          precio_unitario: number
          producto_id: string
          subtotal: number
          venta_id: string
        }
        Update: {
          cantidad?: number
          cantidad_devuelta?: number
          created_at?: string
          id?: string
          precio_unitario?: number
          producto_id?: string
          subtotal?: number
          venta_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "detalle_venta_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "productos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "detalle_venta_venta_id_fkey"
            columns: ["venta_id"]
            isOneToOne: false
            referencedRelation: "venta"
            referencedColumns: ["id"]
          },
        ]
      }
      devolucion: {
        Row: {
          almacen_id: string
          autorizado_por_id: string | null
          checklist_verificado: NonNullable<Json>
          correlativo_nc: number
          created_at: string
          estado_producto: string
          id: string
          metodo_reembolso: Database["public"]["Enums"]["metodo_pago"]
          monto_total: number
          motivo_detalle: string
          motivo_tipo: string
          movimiento_id: string | null
          negocio_id: string
          referencia_reembolso: string | null
          reingresa_stock: boolean
          serie_nc: string
          solicitante_documento: string
          solicitante_nombre: string
          usuario_id: string
          venta_id: string
        }
        ComputedFields: never
        Insert: {
          almacen_id: string
          autorizado_por_id?: string | null
          checklist_verificado?: NonNullable<Json>
          correlativo_nc: number
          created_at?: string
          estado_producto: string
          id?: string
          metodo_reembolso?: Database["public"]["Enums"]["metodo_pago"]
          monto_total: number
          motivo_detalle: string
          motivo_tipo: string
          movimiento_id?: string | null
          negocio_id: string
          referencia_reembolso?: string | null
          reingresa_stock?: boolean
          serie_nc: string
          solicitante_documento: string
          solicitante_nombre: string
          usuario_id: string
          venta_id: string
        }
        Update: {
          almacen_id?: string
          autorizado_por_id?: string | null
          checklist_verificado?: NonNullable<Json>
          correlativo_nc?: number
          created_at?: string
          estado_producto?: string
          id?: string
          metodo_reembolso?: Database["public"]["Enums"]["metodo_pago"]
          monto_total?: number
          motivo_detalle?: string
          motivo_tipo?: string
          movimiento_id?: string | null
          negocio_id?: string
          referencia_reembolso?: string | null
          reingresa_stock?: boolean
          serie_nc?: string
          solicitante_documento?: string
          solicitante_nombre?: string
          usuario_id?: string
          venta_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "devolucion_almacen_id_fkey"
            columns: ["almacen_id"]
            isOneToOne: false
            referencedRelation: "almacen"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_autorizado_por_id_fkey"
            columns: ["autorizado_por_id"]
            isOneToOne: false
            referencedRelation: "usuarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_movimiento_id_fkey"
            columns: ["movimiento_id"]
            isOneToOne: false
            referencedRelation: "movimiento_inventario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_venta_id_fkey"
            columns: ["venta_id"]
            isOneToOne: false
            referencedRelation: "venta"
            referencedColumns: ["id"]
          },
        ]
      }
      inventario: {
        Row: {
          almacen_id: string
          created_at: string
          id: string
          producto_id: string
          stock_actual: number
          ubicacion: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          almacen_id: string
          created_at?: string
          id?: string
          producto_id: string
          stock_actual?: number
          ubicacion?: string | null
          updated_at?: string
        }
        Update: {
          almacen_id?: string
          created_at?: string
          id?: string
          producto_id?: string
          stock_actual?: number
          ubicacion?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventario_almacen_id_fkey"
            columns: ["almacen_id"]
            isOneToOne: false
            referencedRelation: "almacen"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventario_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "productos"
            referencedColumns: ["id"]
          },
        ]
      }
      movimiento_inventario: {
        Row: {
          almacen_destino_id: string | null
          almacen_origen_id: string | null
          created_at: string
          fecha: string
          id: string
          motivo: string
          negocio_id: string
          referencia_id: string | null
          referencia_tipo: string | null
          tipo: Database["public"]["Enums"]["tipo_movimiento"]
          usuario_id: string
        }
        ComputedFields: never
        Insert: {
          almacen_destino_id?: string | null
          almacen_origen_id?: string | null
          created_at?: string
          fecha?: string
          id?: string
          motivo: string
          negocio_id: string
          referencia_id?: string | null
          referencia_tipo?: string | null
          tipo: Database["public"]["Enums"]["tipo_movimiento"]
          usuario_id: string
        }
        Update: {
          almacen_destino_id?: string | null
          almacen_origen_id?: string | null
          created_at?: string
          fecha?: string
          id?: string
          motivo?: string
          negocio_id?: string
          referencia_id?: string | null
          referencia_tipo?: string | null
          tipo?: Database["public"]["Enums"]["tipo_movimiento"]
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "movimiento_inventario_almacen_destino_id_fkey"
            columns: ["almacen_destino_id"]
            isOneToOne: false
            referencedRelation: "almacen"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimiento_inventario_almacen_origen_id_fkey"
            columns: ["almacen_origen_id"]
            isOneToOne: false
            referencedRelation: "almacen"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimiento_inventario_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "movimiento_inventario_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuarios"
            referencedColumns: ["id"]
          },
        ]
      }
      negocio: {
        Row: {
          activo: boolean
          created_at: string
          direccion: string | null
          email: string | null
          exigir_empaque_sellado: boolean
          id: string
          logo_url: string | null
          nombre: string
          permitir_devolucion_parcial: boolean
          politica_reembolso_dias: number
          politica_reembolso_texto: string | null
          ruc: string | null
          telefono: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          created_at?: string
          direccion?: string | null
          email?: string | null
          exigir_empaque_sellado?: boolean
          id?: string
          logo_url?: string | null
          nombre: string
          permitir_devolucion_parcial?: boolean
          politica_reembolso_dias?: number
          politica_reembolso_texto?: string | null
          ruc?: string | null
          telefono?: string | null
          updated_at?: string
        }
        Update: {
          activo?: boolean
          created_at?: string
          direccion?: string | null
          email?: string | null
          exigir_empaque_sellado?: boolean
          id?: string
          logo_url?: string | null
          nombre?: string
          permitir_devolucion_parcial?: boolean
          politica_reembolso_dias?: number
          politica_reembolso_texto?: string | null
          ruc?: string | null
          telefono?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      pago: {
        Row: {
          created_at: string
          culqi_charge_id: string | null
          estado: string
          id: string
          metodo: Database["public"]["Enums"]["metodo_pago"]
          moneda: string
          monto: number
          negocio_id: string
          referencia: string | null
          referencia_externa: string | null
          updated_at: string
          venta_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          culqi_charge_id?: string | null
          estado?: string
          id?: string
          metodo: Database["public"]["Enums"]["metodo_pago"]
          moneda?: string
          monto: number
          negocio_id: string
          referencia?: string | null
          referencia_externa?: string | null
          updated_at?: string
          venta_id: string
        }
        Update: {
          created_at?: string
          culqi_charge_id?: string | null
          estado?: string
          id?: string
          metodo?: Database["public"]["Enums"]["metodo_pago"]
          moneda?: string
          monto?: number
          negocio_id?: string
          referencia?: string | null
          referencia_externa?: string | null
          updated_at?: string
          venta_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pago_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pago_venta_id_fkey"
            columns: ["venta_id"]
            isOneToOne: false
            referencedRelation: "venta"
            referencedColumns: ["id"]
          },
        ]
      }
      productos: {
        Row: {
          activo: boolean
          categoria_id: string | null
          codigo_barras: string | null
          costo: number
          created_at: string
          descripcion: string | null
          id: string
          negocio_id: string
          nombre: string
          precio_soles: number
          precio_venta: number
          sku: string | null
          stock: number
          stock_minimo: number
          unidad_medida_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          categoria_id?: string | null
          codigo_barras?: string | null
          costo?: number
          created_at?: string
          descripcion?: string | null
          id?: string
          negocio_id: string
          nombre: string
          precio_soles?: number
          precio_venta?: number
          sku?: string | null
          stock?: number
          stock_minimo?: number
          unidad_medida_id?: string | null
          updated_at?: string
        }
        Update: {
          activo?: boolean
          categoria_id?: string | null
          codigo_barras?: string | null
          costo?: number
          created_at?: string
          descripcion?: string | null
          id?: string
          negocio_id?: string
          nombre?: string
          precio_soles?: number
          precio_venta?: number
          sku?: string | null
          stock?: number
          stock_minimo?: number
          unidad_medida_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "productos_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categoria"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "productos_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "productos_unidad_medida_id_fkey"
            columns: ["unidad_medida_id"]
            isOneToOne: false
            referencedRelation: "unidad_medida"
            referencedColumns: ["id"]
          },
        ]
      }
      proveedor: {
        Row: {
          activo: boolean
          contacto_nombre: string | null
          created_at: string
          direccion: string | null
          email: string | null
          id: string
          negocio_id: string
          razon_social: string
          ruc: string | null
          telefono: string | null
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          contacto_nombre?: string | null
          created_at?: string
          direccion?: string | null
          email?: string | null
          id?: string
          negocio_id: string
          razon_social: string
          ruc?: string | null
          telefono?: string | null
        }
        Update: {
          activo?: boolean
          contacto_nombre?: string | null
          created_at?: string
          direccion?: string | null
          email?: string | null
          id?: string
          negocio_id?: string
          razon_social?: string
          ruc?: string | null
          telefono?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "proveedor_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
        ]
      }
      solicitud_traslado: {
        Row: {
          cantidad: number
          created_at: string
          estado: string
          fecha_respuesta: string | null
          fecha_solicitud: string
          id: string
          mensaje: string
          negocio_id: string
          prioridad: string
          producto_id: string | null
          respuesta: string | null
          sede_destino_id: string
          sede_origen_id: string
          updated_at: string
          usuario_emisor_id: string | null
          usuario_receptor_id: string | null
        }
        ComputedFields: never
        Insert: {
          cantidad?: number
          created_at?: string
          estado?: string
          fecha_respuesta?: string | null
          fecha_solicitud?: string
          id?: string
          mensaje: string
          negocio_id: string
          prioridad?: string
          producto_id?: string | null
          respuesta?: string | null
          sede_destino_id: string
          sede_origen_id: string
          updated_at?: string
          usuario_emisor_id?: string | null
          usuario_receptor_id?: string | null
        }
        Update: {
          cantidad?: number
          created_at?: string
          estado?: string
          fecha_respuesta?: string | null
          fecha_solicitud?: string
          id?: string
          mensaje?: string
          negocio_id?: string
          prioridad?: string
          producto_id?: string | null
          respuesta?: string | null
          sede_destino_id?: string
          sede_origen_id?: string
          updated_at?: string
          usuario_emisor_id?: string | null
          usuario_receptor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "solicitud_traslado_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "solicitud_traslado_producto_id_fkey"
            columns: ["producto_id"]
            isOneToOne: false
            referencedRelation: "productos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "solicitud_traslado_sede_destino_id_fkey"
            columns: ["sede_destino_id"]
            isOneToOne: false
            referencedRelation: "almacen"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "solicitud_traslado_sede_origen_id_fkey"
            columns: ["sede_origen_id"]
            isOneToOne: false
            referencedRelation: "almacen"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "solicitud_traslado_usuario_emisor_id_fkey"
            columns: ["usuario_emisor_id"]
            isOneToOne: false
            referencedRelation: "usuarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "solicitud_traslado_usuario_receptor_id_fkey"
            columns: ["usuario_receptor_id"]
            isOneToOne: false
            referencedRelation: "usuarios"
            referencedColumns: ["id"]
          },
        ]
      }
      unidad_medida: {
        Row: {
          activo: boolean
          codigo: string
          created_at: string
          id: string
          negocio_id: string
          nombre: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          codigo: string
          created_at?: string
          id?: string
          negocio_id: string
          nombre: string
        }
        Update: {
          activo?: boolean
          codigo?: string
          created_at?: string
          id?: string
          negocio_id?: string
          nombre?: string
        }
        Relationships: [
          {
            foreignKeyName: "unidad_medida_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
        ]
      }
      usuarios: {
        Row: {
          activo: boolean
          almacen_id: string | null
          created_at: string
          email: string
          id: string
          negocio_id: string | null
          nombre_completo: string
          rol: Database["public"]["Enums"]["rol_usuario"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          almacen_id?: string | null
          created_at?: string
          email: string
          id: string
          negocio_id?: string | null
          nombre_completo: string
          rol?: Database["public"]["Enums"]["rol_usuario"]
          updated_at?: string
        }
        Update: {
          activo?: boolean
          almacen_id?: string | null
          created_at?: string
          email?: string
          id?: string
          negocio_id?: string | null
          nombre_completo?: string
          rol?: Database["public"]["Enums"]["rol_usuario"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "usuarios_almacen_id_fkey"
            columns: ["almacen_id"]
            isOneToOne: false
            referencedRelation: "almacen"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usuarios_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
        ]
      }
      venta: {
        Row: {
          almacen_origen_id: string
          cliente_id: string | null
          codigo_verificacion: string
          correlativo: number
          created_at: string
          estado: Database["public"]["Enums"]["estado_venta"]
          fecha_emision: string
          id: string
          impuesto: number
          movimiento_id: string | null
          negocio_id: string
          serie: string
          subtotal: number
          total: number
          updated_at: string
          usuario_id: string
        }
        ComputedFields: never
        Insert: {
          almacen_origen_id: string
          cliente_id?: string | null
          codigo_verificacion?: string
          correlativo: number
          created_at?: string
          estado?: Database["public"]["Enums"]["estado_venta"]
          fecha_emision?: string
          id?: string
          impuesto?: number
          movimiento_id?: string | null
          negocio_id: string
          serie?: string
          subtotal?: number
          total?: number
          updated_at?: string
          usuario_id: string
        }
        Update: {
          almacen_origen_id?: string
          cliente_id?: string | null
          codigo_verificacion?: string
          correlativo?: number
          created_at?: string
          estado?: Database["public"]["Enums"]["estado_venta"]
          fecha_emision?: string
          id?: string
          impuesto?: number
          movimiento_id?: string | null
          negocio_id?: string
          serie?: string
          subtotal?: number
          total?: number
          updated_at?: string
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venta_almacen_origen_id_fkey"
            columns: ["almacen_origen_id"]
            isOneToOne: false
            referencedRelation: "almacen"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venta_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "cliente"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venta_movimiento_id_fkey"
            columns: ["movimiento_id"]
            isOneToOne: false
            referencedRelation: "movimiento_inventario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venta_negocio_id_fkey"
            columns: ["negocio_id"]
            isOneToOne: false
            referencedRelation: "negocio"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venta_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuarios"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      mi_negocio_id: { Args: Record<PropertyKey, never>; Returns: string }
      mi_rol: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["rol_usuario"]
      }
      registrar_compra: {
        Args: {
          p_almacen_destino_id: string
          p_detalles: Json
          p_negocio_id: string
          p_notas?: string
          p_numero_comprobante: string
          p_proveedor_id: string
          p_usuario_id: string
        }
        Returns: string
      }
      registrar_devolucion: {
        Args: {
          p_almacen_id: string
          p_autorizado_por_id?: string
          p_checklist: Json
          p_codigo_verificacion?: string
          p_detalles: Json
          p_estado_producto: string
          p_metodo_reembolso: Database["public"]["Enums"]["metodo_pago"]
          p_motivo_detalle: string
          p_motivo_tipo: string
          p_negocio_id: string
          p_referencia_reembolso?: string
          p_solicitante_documento: string
          p_solicitante_nombre: string
          p_usuario_id: string
          p_venta_id: string
        }
        Returns: Json
      }
      registrar_movimiento: {
        Args: {
          p_almacen_destino_id?: string
          p_almacen_origen_id?: string
          p_detalles?: Json
          p_motivo: string
          p_negocio_id: string
          p_referencia_id?: string
          p_referencia_tipo?: string
          p_tipo: Database["public"]["Enums"]["tipo_movimiento"]
          p_usuario_id: string
        }
        Returns: string
      }
      registrar_negocio_y_admin: {
        Args: {
          p_nombre_completo?: string
          p_nombre_negocio: string
          p_ruc?: string
          p_user_id?: string
        }
        Returns: Json
      }
      registrar_venta: {
        Args: {
          p_almacen_origen_id: string
          p_cliente_id: string
          p_culqi_charge_id?: string
          p_detalles: Json
          p_metodo_pago?: Database["public"]["Enums"]["metodo_pago"]
          p_negocio_id: string
          p_serie: string
          p_usuario_id: string
        }
        Returns: Json
      }
    }
    Enums: {
      estado_compra: "PENDIENTE" | "RECIBIDA" | "CANCELADA"
      estado_venta: "PENDIENTE" | "PAGADA" | "ANULADA" | "DEVOLUCION_PARCIAL"
      metodo_pago: "EFECTIVO" | "TARJETA" | "TRANSFERENCIA" | "CULQI" | "OTRO"
      rol_usuario: "admin" | "almacenero" | "vendedor"
      tipo_movimiento: "ENTRADA" | "SALIDA" | "AJUSTE" | "TRANSFERENCIA"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      estado_compra: ["PENDIENTE", "RECIBIDA", "CANCELADA"],
      estado_venta: ["PENDIENTE", "PAGADA", "ANULADA", "DEVOLUCION_PARCIAL"],
      metodo_pago: ["EFECTIVO", "TARJETA", "TRANSFERENCIA", "CULQI", "OTRO"],
      rol_usuario: ["admin", "almacenero", "vendedor"],
      tipo_movimiento: ["ENTRADA", "SALIDA", "AJUSTE", "TRANSFERENCIA"],
    },
  },
} as const
