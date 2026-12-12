import { createContext } from "react";

// Shared login state: { token1, user, islogged, login(token, user), logout() }
export const AppContext = createContext();
