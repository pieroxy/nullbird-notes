/** The pages every app has; an app adds its own to its routes. */
export enum Endpoints {
  LOGIN = "/login",
  HOME = "/",
  ACCOUNT = "/account",
  ACCOUNT_SECTION = "/account/:section",
  ADMIN = "/admin",
  ADMIN_SECTION = "/admin/:section",
  ADMIN_USER = "/admin/users/:username",
}
