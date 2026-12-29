import { Kysely, Transaction } from 'kysely';
import { db } from './db';
import { DB } from './db.types';

type Exec = Kysely<DB> | Transaction<DB>;

export type NotificationItem = {
    id: number;
    kind: string;
    fire_id: string;
    slug: string;
    public_name: string | null;
    official_name: string | null;
    status: string;
    feature_count: number;
    created_at: string;
    read_at: string | null;
};

const parseFeatureCount = (detail: string | null): number => {
    if (detail == null) {
        return 0;
    }
    try {
        const parsed = JSON.parse(detail) as { featureIds?: unknown };
        return Array.isArray(parsed.featureIds) ? parsed.featureIds.length : 0;
    } catch {
        return 0;
    }
};

export const notifyNewFire = async (exec: Exec, fireId: string, at: Date): Promise<void> => {
    await exec
        .insertInto('notification')
        .values({
            fire_id: fireId,
            kind: 'new-fire',
            detail: null,
            created_at: at.toISOString(),
        })
        .execute();
};

export const notifyNewMembers = async (
    exec: Exec,
    fireId: string,
    featureIds: string[],
    at: Date,
): Promise<void> => {
    if (featureIds.length === 0) {
        return;
    }
    await exec
        .insertInto('notification')
        .values({
            fire_id: fireId,
            kind: 'new-snapshot',
            detail: JSON.stringify({ featureIds }),
            created_at: at.toISOString(),
        })
        .execute();
};

const notificationQuery = (userId: string) =>
    db
        .selectFrom('notification')
        .innerJoin('fire', 'fire.id', 'notification.fire_id')
        .leftJoin('user_notification', (join) =>
            join
                .onRef('user_notification.notification_id', '=', 'notification.id')
                .on('user_notification.user_id', '=', userId),
        )
        .where('fire.retired_at', 'is', null)
        .select([
            'notification.id',
            'notification.kind',
            'notification.fire_id',
            'notification.detail',
            'notification.created_at',
            'fire.slug',
            'fire.public_name',
            'fire.official_name',
            'fire.status',
            'user_notification.read_at',
        ]);

type QueryRow = {
    id: number;
    kind: string;
    fire_id: string;
    detail: string | null;
    created_at: string;
    slug: string;
    public_name: string | null;
    official_name: string | null;
    status: string;
    read_at: string | null;
};

const toItem = (row: QueryRow): NotificationItem => ({
    id: row.id,
    kind: row.kind,
    fire_id: row.fire_id,
    slug: row.slug,
    public_name: row.public_name,
    official_name: row.official_name,
    status: row.status,
    feature_count: parseFeatureCount(row.detail),
    created_at: row.created_at,
    read_at: row.read_at,
});

export const listNotifications = async (
    userId: string,
): Promise<{ unread: NotificationItem[]; recent: NotificationItem[] }> => {
    const [unread, recent] = await Promise.all([
        notificationQuery(userId)
            .where('user_notification.read_at', 'is', null)
            .where('user_notification.dismissed_at', 'is', null)
            .orderBy('notification.created_at', 'desc')
            .orderBy('notification.id', 'desc')
            .execute(),
        notificationQuery(userId)
            .where('user_notification.read_at', 'is not', null)
            .where('user_notification.dismissed_at', 'is', null)
            .orderBy('notification.created_at', 'desc')
            .orderBy('notification.id', 'desc')
            .limit(10)
            .execute(),
    ]);
    return { unread: unread.map(toItem), recent: recent.map(toItem) };
};

const notificationExists = async (notificationId: number): Promise<boolean> => {
    const row = await db
        .selectFrom('notification')
        .select('id')
        .where('id', '=', notificationId)
        .executeTakeFirst();
    return row != null;
};

export const markNotificationRead = async (
    userId: string,
    notificationId: number,
): Promise<boolean> => {
    if (!(await notificationExists(notificationId))) {
        return false;
    }
    const now = new Date().toISOString();
    await db
        .insertInto('user_notification')
        .values({
            user_id: userId,
            notification_id: notificationId,
            read_at: now,
            dismissed_at: null,
        })
        .onConflict((oc) =>
            oc.columns(['user_id', 'notification_id']).doUpdateSet({ read_at: now }),
        )
        .execute();
    return true;
};

export const dismissNotification = async (
    userId: string,
    notificationId: number,
): Promise<boolean> => {
    if (!(await notificationExists(notificationId))) {
        return false;
    }
    const now = new Date().toISOString();
    await db
        .insertInto('user_notification')
        .values({
            user_id: userId,
            notification_id: notificationId,
            read_at: now,
            dismissed_at: now,
        })
        .onConflict((oc) =>
            oc.columns(['user_id', 'notification_id']).doUpdateSet({ dismissed_at: now }),
        )
        .execute();
    return true;
};
