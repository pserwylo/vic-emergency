import { Kysely } from 'kysely';
import { Geometry } from 'geojson';
import { geometryMetrics } from '../fires/geometry';

type GeometryTable = {
    geometry: {
        feature_id: string;
        hash: string;
        geometry: string;
        area_km2: number;
    };
};

export async function up(db: Kysely<unknown>): Promise<void> {
    const tables = await db.introspection.getTables();
    const geometryColumns = new Set(
        (tables.find((table) => table.name === 'geometry')?.columns ?? []).map((col) => col.name),
    );
    if (!geometryColumns.has('area_km2')) {
        await db.schema
            .alterTable('geometry')
            .addColumn('area_km2', 'real', (col) => col.notNull().defaultTo(0))
            .execute();
    }

    const typed = db as unknown as Kysely<GeometryTable>;
    const rows = await typed
        .selectFrom('geometry')
        .select(['feature_id', 'hash', 'geometry'])
        .execute();
    for (const row of rows) {
        let areaKm2 = 0;
        try {
            const parsed = JSON.parse(row.geometry) as Geometry;
            areaKm2 = geometryMetrics(parsed)?.areaKm2 ?? 0;
        } catch {
            // Malformed geometry rows keep zero area.
        }
        await typed
            .updateTable('geometry')
            .set({ area_km2: areaKm2 })
            .where('feature_id', '=', row.feature_id)
            .where('hash', '=', row.hash)
            .execute();
    }
}

export async function down(db: Kysely<unknown>): Promise<void> {
    await db.schema.alterTable('geometry').dropColumn('area_km2').execute();
}
