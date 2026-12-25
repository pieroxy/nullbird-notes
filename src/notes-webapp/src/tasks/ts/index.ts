import "../css/style.scss";
import { AuthenticatedPageResolver } from "../../common/ts/utils/AuthenticatedPageResolver";
import { Endpoints } from "../../common/ts/utils/navigation/Endpoints";
import { startApp } from "../../common/ts/utils/startApp";
import { TasksPage } from "./components/pages/TasksPage";
import { tasksApp } from "./TasksApp";

startApp(tasksApp, { [Endpoints.HOME]: new AuthenticatedPageResolver(TasksPage) });
