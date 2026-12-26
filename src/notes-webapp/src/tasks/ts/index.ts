import "../css/style.scss";
import { AuthenticatedPageResolver } from "../../common/ts/utils/AuthenticatedPageResolver";
import { Endpoints } from "../../common/ts/utils/navigation/Endpoints";
import { startApp } from "../../common/ts/utils/startApp";
import { TaskPage } from "./components/pages/TaskPage";
import { tasksApp } from "./TasksApp";
import { TASK_MODE_ROUTE, TASK_ROUTE } from "./utils/navigation/TaskRoute";

// One resolver: the page stays from one of its routes to another.
const page = new AuthenticatedPageResolver(TaskPage);

startApp(tasksApp, { [Endpoints.HOME]: page, [TASK_ROUTE]: page, [TASK_MODE_ROUTE]: page });
