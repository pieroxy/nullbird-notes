import "../css/style.scss";
import { NotesPage } from "./components/pages/NotesPage";
import { notesApp } from "./NotesApp";
import { AuthenticatedPageResolver } from "../../common/ts/utils/AuthenticatedPageResolver";
import { NOTE_ROUTE } from "./utils/navigation/NoteRoute";
import { Endpoints } from "../../common/ts/utils/navigation/Endpoints";
import { startApp } from "../../common/ts/utils/startApp";

// One resolver for both routes: see AuthenticatedPageResolver.
const notes = new AuthenticatedPageResolver(NotesPage);
startApp(notesApp, { [Endpoints.HOME]: notes, [NOTE_ROUTE]: notes });
