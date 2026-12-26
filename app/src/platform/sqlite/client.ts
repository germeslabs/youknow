/** The connection settings and the tables are shared with the worker, see `shared/src/db`. */
export {
	openDatabase as createSqliteDatabase,
	type SqliteDatabase,
} from "@youknow/shared/db";
