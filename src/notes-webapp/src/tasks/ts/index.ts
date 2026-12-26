import "../css/style.scss";
import { AuthenticatedPageResolver } from "../../common/ts/utils/AuthenticatedPageResolver";
import { Endpoints } from "../../common/ts/utils/navigation/Endpoints";
import { startApp } from "../../common/ts/utils/startApp";
import { ListPage } from "./components/pages/ListPage";
import { ListsPage } from "./components/pages/ListsPage";
import { tasksApp } from "./TasksApp";
import { LIST_ROUTE } from "./utils/navigation/ListRoute";

startApp(tasksApp, { [Endpoints.HOME]: new AuthenticatedPageResolver(ListsPage), [LIST_ROUTE]: new AuthenticatedPageResolver(ListPage) });
