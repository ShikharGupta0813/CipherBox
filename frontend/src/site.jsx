import "./site.css";
import Navbar from "./navbar.jsx";
import  { AppContext } from "./appContext";
import Image1 from "./assets/2.jpeg";
import Footer from "./footer.jsx";
import { useState, useContext } from 'react';
import gsap from 'gsap';
import { useNavigate } from "react-router-dom";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

const Site = () => {
 
  const {islogged} = useContext(AppContext);
  const navigate=useNavigate();

  const [textAnim1,setTextAnim1] = useState("");
  const [textAnim2,setTextAnim2] = useState("");
  const [warning, setWarning] = useState(null);
  
  function showWarning(message) {
    setWarning(message);
    // Auto-close the warning after 3 seconds
    setTimeout(() => {
      setWarning(null);
    }, 3000);
  }

  function hovDocument(){
    setTextAnim1("Documents");
    setTimeout(()=>{
      gsap.from(".textAnim1 span", {
        y: 100,
        opacity: 0,
        duration: 0.3,
        delay: 0.2,
        stagger: 0.1
      })
    }, 1);
  }

  function hovChat(){
    setTextAnim2("Chats")
    setTimeout(()=>{
      gsap.from(".textAnim2 span", {
        y: 100,
        opacity: 0,
        duration: 0.3,
        delay: 0.2,
        stagger: 0.1
      })
    }, 1);
  }

  function hovNothingDoc(){
    setTextAnim1("")
  }

  function hovNothingChat(){
    setTextAnim2("")
  }

  function clickDocs(e){
    e.stopPropagation();
    if(islogged){
    navigate("/Docs");
    }else{
      //toast.warn("You are not logged in. Please log in to access this feature.")
      showWarning("You are not logged in. Please log in to access this feature.");
        
    };
  }
  function clickChat(){
    if(islogged){
    navigate("/Chat");
    }else{
      //toast.warn("You are not logged in. Please log in to access this feature.")
      showWarning("You are not logged in. Please log in to access this feature.");
    }
  }

  return (
    <>
    <div className="body2">
      <Navbar />
      <div className="loadingnum2">
        <div className="lines2">
          <h2>ENCRYPTED CHAT</h2>
          <h2>
            <img src={Image1} className="src" />
            AND
          </h2>
          <h2>DOCUMENT SHARING</h2>
        </div>
        <div className="loadingbar2"></div>
        <div className="marquee">
          <div className="marquee__content">
            <p>
              Your ultimate vault for secure file storage and private messaging.
              Protect and share documents with full encryption, control access
              with ease, and enjoy secure, real-time chats.
            </p>
          </div>
          <div className="marquee__content">
            <p>
              Your ultimate vault for secure file storage and private messaging.
              Protect and share documents with full encryption, control access
              with ease, and enjoy secure, real-time chats.
            </p>
          </div>
        </div>
        <div className="extra-content">
          <p>
            <b>CipherBox</b> redefines privacy in digital communication and
            storage. It&rsquo;s perfect for anyone needing a secure way to store,
            share, and manage sensitive files—ideal for professionals, students,
            and anyone who values privacy. With seamless end-to-end encryption,
            it keeps documents safe from unauthorized access and ensures that
            messages stay confidential.
          </p>
          <hr />
          <div className="container4">
            <div className="con1">Shikhar Gupta</div>
            <div className="con2">
              Aspiring Software Development Engineer with a strong foundation in
              Data Structures and Algorithms (DSA), MERN Stack development, and
              cloud technologies. Proficient in C++, Java, and Python, with
              experience deploying scalable web applications on AWS. Skilled in
              enhancing system performance and data security, demonstrated
              through projects involving MERN, NLP, encryption, and secure cloud
              storage.
            </div>
            <div className="con3">
              S:
              <ul>
                <li>
                  <a href="https://www.linkedin.com/in/shikhar-gupta-389552251/">
                    Linkedin
                  </a>
                </li>
                <li>
                  <a href="https://github.com/ShikharGupta0813/">Github</a>
                </li>
                <li>
                  <a href="https://www.instagram.com/_gupta_shikhar/">
                    Instagram
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </div>
        <div className="main">
        {warning && (
        <div className="custom-warning">
          <span>{warning}</span>
        </div>
      )}
          <div className="doc" onMouseEnter={hovDocument} onMouseLeave={hovNothingDoc} onClick={clickDocs}>Document    Sharing And Storage in Encrypted Form <br /><p>Click Here</p>
            <div className="textAnim1">
              {textAnim1.split("").map((char, index) => (<span key={index}>{char}</span>))}
            </div>
          </div>
          <div className="chaT" onMouseEnter={hovChat} onMouseLeave={hovNothingChat} onClick={clickChat}>Encrypted Chat System <br /> <p>Click Here</p>
            <div className="textAnim2">
              {textAnim2.split("").map((char, index) => (<span key={index}>{char}</span>))}
            </div>
          </div>

         </div>
         <div className="tecH">
          <div className="tech">
            <ul>
              <li>React</li>
              <li>Node</li>
              <li>Express</li>
              <li>MongoDb</li>
              <li>JWT</li>
              <li>GSAP</li>
              <li>Socket.io</li>
            </ul>
          </div>
          <div className="workflow">
            <ul>
            <li>
            Sign up and log in: passwords are hashed with bcrypt and every
            request carries a JWT. Upload: each file gets its own random key and
            is encrypted with AES-256-GCM before it touches the disk; that key is
            itself encrypted with the server&rsquo;s master key. Share: the owner
            gives access to another user by username and can take it back at
            any time. Download: only the owner or people it is shared with can
            decrypt it. Chat: messages travel in real time over Socket.io and
            are stored encrypted the same way. Logout clears the session.
            </li></ul>
          </div>
        </div>
        <Footer />
      </div>
    </div>
    <ToastContainer />
    </>
  );
};

export default Site;
