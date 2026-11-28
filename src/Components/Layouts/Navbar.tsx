import React, { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { CommonService } from "../../Services/commonServices";
import "../../Styles/Navbar.css";

export const Navbar: React.FC = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const isAuthenticated = CommonService.IsAuthenticated();
    const [isExamMenuOpen, setIsExamMenuOpen] = useState<boolean>(false);

    const handleLogout = () => {
        CommonService.ClearSession();
        navigate("/login");
    };

    const isExamManagementActive = [
        "/exams",
        "/syllabus",
        "/grades",
        "/questions"
    ].includes(location.pathname);

    useEffect(() => {
        setIsExamMenuOpen(false);
    }, [location.pathname]);

    const handleToggleExamMenuAndShowList = () => {
        setIsExamMenuOpen(prev => !prev);
        navigate("/exams?section=list", { state: { esqSection: "list" } });
    };

    const handleSelectExamSection = (section: "exams" | "syllabus" | "grades" | "questions" | "ai") => {
        setIsExamMenuOpen(false);
        navigate(`/exams?section=${section}`, { state: { esqSection: section } });
    };

    return (
        <nav className="app-navbar">
            <h3 className="navbar-brand">
                <Link to="/">AI EXAMINER</Link>
            </h3>
            <div className="navbar-links">
                {!isAuthenticated ? (
                    <div className="nav-auth-buttons">
                        <Link to="/login" className="nav-login-btn">Login</Link>
                        <Link to="/register" className="nav-signup-btn">Sign Up</Link>
                    </div>
                ) : (
                    <>
                        <div className="nav-dropdown">
                            <button
                                type="button"
                                onClick={handleToggleExamMenuAndShowList}
                                className={`nav-dropdown-toggle ${isExamManagementActive ? "nav-item-active" : ""}`}
                                aria-expanded={isExamMenuOpen}
                            >
                                Exam & Syllabus Management {isExamMenuOpen ? "▴" : "▾"}
                            </button>

                            {isExamMenuOpen && (
                                <div className="nav-dropdown-menu" role="menu">
                                    <button
                                        type="button"
                                        role="menuitem"
                                        className="nav-dropdown-item"
                                        onClick={() => handleSelectExamSection("exams")}
                                    >
                                        Exams
                                    </button>
                                    <button
                                        type="button"
                                        role="menuitem"
                                        className="nav-dropdown-item"
                                        onClick={() => handleSelectExamSection("syllabus")}
                                    >
                                        Syllabus
                                    </button>
                                    <button
                                        type="button"
                                        role="menuitem"
                                        className="nav-dropdown-item"
                                        onClick={() => handleSelectExamSection("grades")}
                                    >
                                        Grades
                                    </button>
                                    <button
                                        type="button"
                                        role="menuitem"
                                        className="nav-dropdown-item"
                                        onClick={() => handleSelectExamSection("questions")}
                                    >
                                        Questions & Sets
                                    </button>
                                    <button
                                        type="button"
                                        role="menuitem"
                                        className="nav-dropdown-item"
                                        onClick={() => handleSelectExamSection("ai")}
                                    >
                                        AI Question Generator
                                    </button>
                                </div>
                            )}
                        </div>
                        <Link 
                            to="/exam-assessment" 
                            className={location.pathname === "/exam-assessment" ? "nav-item-active" : ""}
                        >
                            Exam Assessment
                        </Link>
                        <Link 
                            to="/faculty/assign-students" 
                            className={location.pathname === "/faculty/assign-students" ? "nav-item-active" : ""}
                        >
                            Faculty: Assign Students
                        </Link>
                        <Link 
                            to="/grading" 
                            className={location.pathname === "/grading" ? "nav-item-active" : ""}
                        >
                            Grading Portal
                        </Link>
                        <button onClick={handleLogout} className="logout-btn">
                            Logout
                        </button>
                    </>
                )}
            </div>
        </nav>
    );
};

export default Navbar;