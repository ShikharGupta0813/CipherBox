import "./navbar.css";
import { useNavigate } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { useContext } from "react";
import { AppContext } from "./appContext";

const Navbar = () => {
  const { islogged, user, logout } = useContext(AppContext);
  const navigate = useNavigate();

  function clickLogin() {
    if (!islogged) {
      navigate("/Login");
    } else {
      toast.warn("You are already logged in !!");
    }
  }

  function clickSignUp() {
    if (!islogged) {
      navigate("/SignUp");
    } else {
      toast.warn("You are already logged in !!");
    }
  }

  function clickLogout() {
    logout();
    toast.info("You are logged out.");
    navigate("/Site");
  }

  return (
    <>
      <div className="nav">
        <h6 className="heading">
          <b>C</b>ipher<b>B</b>ox
        </h6>
        <div className="nav2">
          {islogged ? (
            <>
              <p className="login nav-user">Hi, {user ? user.username : "there"}</p>
              <p className="signup" onClick={clickLogout}>
                Logout
              </p>
            </>
          ) : (
            <>
              <p className="login" onClick={clickLogin}>
                Login
              </p>
              <p className="signup" onClick={clickSignUp}>
                SignUp
              </p>
            </>
          )}
        </div>
      </div>
      <ToastContainer />
    </>
  );
};

export default Navbar;
