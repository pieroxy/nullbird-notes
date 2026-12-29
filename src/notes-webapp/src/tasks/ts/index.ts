import "../css/style.scss";
import { AuthenticatedPageResolver } from "../../common/ts/utils/AuthenticatedPageResolver";
import { Endpoints } from "../../common/ts/utils/navigation/Endpoints";
import { startApp } from "../../common/ts/utils/startApp";
import { SearchPage } from "./components/pages/SearchPage";
import { StarredPage } from "./components/pages/StarredPage";
import { TodayPage } from "./components/pages/TodayPage";
import { TaskPage } from "./components/pages/TaskPage";
import { tasksApp } from "./TasksApp";
import { SEARCH_ROUTE, STARRED_ROUTE, TASK_MODE_ROUTE, TASK_ROUTE, TODAY_ROUTE } from "./utils/navigation/TaskRoute";
import { listenForSearchKey } from "./utils/SearchState";

// One resolver: the page stays from one of its routes to another.
const page = new AuthenticatedPageResolver(TaskPage);

startApp(tasksApp, {
  [Endpoints.HOME]: page, [TASK_ROUTE]: page, [TASK_MODE_ROUTE]: page,
  [STARRED_ROUTE]: new AuthenticatedPageResolver(StarredPage), [SEARCH_ROUTE]: new AuthenticatedPageResolver(SearchPage),
  [TODAY_ROUTE]: new AuthenticatedPageResolver(TodayPage),
});
listenForSearchKey();
