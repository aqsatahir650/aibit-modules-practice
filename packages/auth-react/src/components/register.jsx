
import { useState } from "react";
import axios from "axios";

function Register({
    apiUrl,
    logoUrl = "",
    backgroundUrl = "",
    loginPath = "/"
}) {
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [notification, setNotification] = useState(false);
    const [message, setMessage] = useState("");

    const showMessage = (text) => {
        setMessage(text);
        setNotification(true);

        setTimeout(() => {
            setNotification(false);
            setMessage("");
        }, 2000);
    };

    const handleSignUp = async (e) => {
        e.preventDefault();

        if (password.length < 8) {
            showMessage("Password must be at least 8 characters long!");
            return;
        }

        if (confirmPassword !== password) {
            showMessage("Passwords do not match!");
            return;
        }

        try {
            const response = await axios.post(
                `${apiUrl}/signup`,
                { username, password }
            );

            if (response.status === 200) {
                showMessage(response.data);
            }
        } catch (error) {
            showMessage(
                typeof error.response?.data === "string"
                    ? error.response.data
                    : "Unable to complete registration"
            );
        }
    };

    return (
        <div
            className="flex h-screen w-full items-center justify-center bg-gray-900 bg-cover bg-no-repeat"
            style={{
                backgroundImage: backgroundUrl
                    ? `url('${backgroundUrl}')`
                    : undefined
            }}
        >
            {notification && (
                <div className="bg-white/60 backdrop-blur-xl z-20 max-w-md absolute right-5 top-5 rounded-lg p-5 shadow">
                    <h1 className="text-xl text-slate-700 font-medium">
                        {message}
                    </h1>
                </div>
            )}

            <div className="rounded-xl bg-gray-800 bg-opacity-50 px-16 py-10 shadow-lg backdrop-blur-md max-sm:px-8">
                <div className="text-white">

                    <div className="mb-8 flex flex-col items-center">
                        {logoUrl && (
                            <img
                                src={logoUrl}
                                width="80"
                                alt="Logo"
                            />
                        )}

                        <h1 className="mb-2 text-2xl mt-3">
                            Registration Page
                        </h1>

                        <span className="text-gray-300">
                            Enter Your Details
                        </span>
                    </div>

                    <form onSubmit={handleSignUp}>

                        <div className="mb-4 text-lg">
                            <input
                                className="rounded-3xl border-none bg-yellow-400 bg-opacity-50 px-6 py-2 text-center text-inherit placeholder-slate-300 shadow-lg outline-none backdrop-blur-md"
                                type="text"
                                name="username"
                                placeholder="Username"
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                autoComplete="username"
                                required
                            />
                        </div>

                        <div className="mb-4 text-lg">
                            <input
                                className="rounded-3xl border-none bg-yellow-400 bg-opacity-50 px-6 py-2 text-center text-inherit placeholder-slate-300 shadow-lg outline-none backdrop-blur-md"
                                type="password"
                                name="password"
                                placeholder="Password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                autoComplete="new-password"
                                required
                            />
                        </div>

                        <div className="mb-4 text-lg">
                            <input
                                className="rounded-3xl border-none bg-yellow-400 bg-opacity-50 px-6 py-2 text-center text-inherit placeholder-slate-300 shadow-lg outline-none backdrop-blur-md"
                                type="password"
                                name="confirmPassword"
                                placeholder="Confirm Password"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                autoComplete="new-password"
                                required
                            />
                        </div>

                        <div className="mt-8 flex justify-center text-lg text-black">
                            <button
                                type="submit"
                                className="rounded-3xl bg-yellow-400 bg-opacity-50 px-10 py-2 text-white shadow-xl backdrop-blur-md transition-colors duration-300 hover:bg-yellow-600"
                            >
                                Register
                            </button>
                        </div>

                        <p className="gap-2 text-center text-white mt-5">
                            Already have an account?{" "}
                            <a
                                href={loginPath}
                                className="font-semibold text-black hover:text-white"
                            >
                                Login
                            </a>
                        </p>

                    </form>
                </div>
            </div>
        </div>
    );
}

export default Register;
