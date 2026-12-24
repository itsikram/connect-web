import React, { Fragment, useState, useCallback, useEffect, useRef } from "react";
import $ from 'jquery'
import { useAuth } from '../hooks/useAuth';
import { useLocation, useNavigate } from "react-router-dom";
import PasswordChecklist from "react-password-checklist"
import isValidEmail from "../utils/isValidEmail";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { format } from 'date-fns';

let SignUP = () => {

    const { signup, googleLogin, isAuthenticated, authError, clearError } = useAuth();
    let pass = useRef(null)
    let cnfmPass = useRef(null)
    const googleButtonRef = useRef(null)
    const [selectedDate, setSelectedDate] = useState(null);
    let navigate = useNavigate();
    const location = useLocation();
    // Adding an account: someone is signed in and stays so (account switcher).
    const isAdding = isAuthenticated && new URLSearchParams(location.search).has('add');

    useEffect(() => {
        // Redirect if already authenticated
        if (isAuthenticated && !isAdding) {
            navigate('/');
        }
    }, [isAuthenticated, isAdding, navigate]);
    
    let closeSignup = (e) => {
        return navigate(isAdding ? '/login?add=1' : '/login')
    }

    let [inputs, setInputs] = useState({
        password: '',
        confirmPassword: '',
        firstName: '',
        email: '',
        gender: '',
        surname: '',
        language: 'eng'
    })
    let [isSigningUp, setIsSigningUp] = useState(false)
    let [isGoogleSigningUp, setIsGoogleSigningUp] = useState(false)
    let [error, setError] = useState({})
    let [dobDate, setDobDate] = useState(null)

    let handleChange = e => {
        let name = e.currentTarget.name;
        let value = e.currentTarget.value;

        // Clear errors when user types
        if (error.message || authError) {
            setError({});
            clearError();
        }

        if (name == 'email') {
            if (isValidEmail(value)) {
                e.target.classList.remove('is-invalid')
            } else {
                e.target.classList.add('is-invalid')

            }
        }
        if (name == 'confirmPassword') {
            if (inputs.password === value) {
                e.target.classList.remove('is-invalid')
            } else {
                e.target.classList.add('is-invalid')

            }
        }

        console.log({
            ...inputs,
            [name]: value
        })

        setInputs(values => {
            return {
                ...values,
                [name]: value
            }
        })
    }

    let handleSubmit = useCallback(async (e) => {
        e.preventDefault();
        setIsSigningUp(true);
        setError({});
        clearError();

        try {
            const result = await signup(inputs);

            if (result.success) {
                $('#signup-form input').val("");
                $('.signup-container').fadeOut('fast');
                
                // Successfully signed up
                // Navigate to home page
                navigate('/');
            } else {
                setError({ message: result.error });
            }
        } catch (e) {
            console.error('Signup error:', e);
            setError({ message: 'An unexpected error occurred. Please try again.' });
        } finally {
            setIsSigningUp(false);
        }
    }, [inputs, signup, clearError, navigate])

    let handlePortfolioClick = useCallback(e => {
        navigate('/portfolio')
    },[])

    // Google OAuth functionality
    const handleGoogleSignIn = useCallback(async (response) => {
        console.log('Google sign-in response:', response);
        setIsGoogleSigningUp(true);
        setError({});
        clearError();
        
        try {
            const { credential } = response;
            
            if (!credential) {
                throw new Error('No credential received from Google');
            }
            
            // Decode the JWT token to get user info
            const payload = JSON.parse(atob(credential.split('.')[1]));
            console.log('Decoded Google payload:', payload);
            
            const { sub: googleId, email, name, picture, given_name, family_name } = payload;

            const googleData = {
                googleId,
                email,
                name,
                photo: picture,
                familyName: family_name,
                givenName: given_name,
                idToken: credential
            };

            console.log('Sending Google data to server:', googleData);

            const result = await googleLogin(googleData);

            if (result.success) {
                // Clear form
                $('#signup-form input').val("");
                $('.signup-container').fadeOut('fast');
                
                // Successfully signed up
                // Navigate to home page
                navigate('/');
            } else {
                setError({ message: result.error });
            }
        } catch (error) {
            console.error('Google sign-in error:', error);
            setError({ message: 'Google sign-in failed. Please try again.' });
        } finally {
            setIsGoogleSigningUp(false);
        }
    }, [googleLogin, clearError]);

    // Make handleGoogleSignIn globally accessible for Google OAuth
    useEffect(() => {
        window.handleGoogleSignIn = handleGoogleSignIn;
        
        return () => {
            delete window.handleGoogleSignIn;
        };
    }, [handleGoogleSignIn]);

    // Load Google Identity Services and draw the one Google button
    useEffect(() => {
        const googleClientId = process.env.REACT_APP_GOOGLE_CLIENT_ID;
        const initializeAndRender = () => {
            if (!window.google || !googleButtonRef.current) return;
            if (!googleClientId) {
                console.error('REACT_APP_GOOGLE_CLIENT_ID is not set. Skipping Google Identity initialization.');
                return;
            }
            try {
                window.google.accounts.id.initialize({
                    client_id: googleClientId,
                    callback: (response) => window.handleGoogleSignIn && window.handleGoogleSignIn(response),
                    auto_select: false,
                    cancel_on_tap_outside: true
                });
                // Google's button is 400px wide at most
                const width = Math.max(200, Math.min(400, Math.floor(googleButtonRef.current.offsetWidth || 400)));
                googleButtonRef.current.innerHTML = '';
                window.google.accounts.id.renderButton(googleButtonRef.current, {
                    type: 'standard',
                    size: 'large',
                    theme: 'outline',
                    text: 'continue_with',
                    shape: 'rectangular',
                    logo_alignment: 'center',
                    locale: 'en',
                    width
                });
            } catch (error) {
                console.error('Error initializing Google Identity Services:', error);
            }
        };

        if (window.google && window.google.accounts) {
            initializeAndRender();
            return undefined;
        }

        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.onload = initializeAndRender;
        script.onerror = () => {
            console.error('Failed to load Google Identity Services script');
        };
        document.body.appendChild(script);

        return () => {
            if (document.body.contains(script)) {
                document.body.removeChild(script);
            }
        };
    }, []);


    return (
        <Fragment>
            <div className="signup-container">

                <div id="signup-form">
                    {isAdding && (
                        <button type="button" className="acc-back" onClick={() => navigate('/')}>
                            <i className="fas fa-arrow-left" aria-hidden="true"></i> Back
                        </button>
                    )}
                    <h1 className="text-center login-heading">Create your account</h1>
                    <p className="auth-subtitle text-center">It&apos;s quick and easy.</p>

                    <div className="forms-container">
                        <div className="full-name">
                            <input onChange={handleChange} name="firstName" className="first-name field" type="text" aria-label="First name" autoComplete="given-name" placeholder="First name" disabled={isSigningUp || isGoogleSigningUp} />
                            <input name="surname" onChange={handleChange} className="surname field" type="text" aria-label="Surname" autoComplete="family-name" placeholder="Surname" disabled={isSigningUp || isGoogleSigningUp} />

                        </div>
                        <div className="form-group">
                            <input onChange={handleChange} name="email" className="email field" type="text" autoComplete="username" inputMode="email" aria-label="Email address or phone number" placeholder="Email address or phone number" disabled={isSigningUp || isGoogleSigningUp} />
                            <div className="invalid-feedback pb-2 fw-bold">
                                Please provide a valid email.
                            </div>
                            <div className="form-group">
                                <label htmlFor="language">Language</label>
                                <select
                                    onChange={handleChange}
                                    name="language"
                                    id="language"
                                    className="language field form-control"
                                    value={inputs.language}
                                    disabled={isSigningUp || isGoogleSigningUp}
                                >
                                    <option value="eng">English</option>
                                    <option value="bn">Bangla</option>
                                </select>
                            </div>
                        </div>

                        <input onChange={handleChange} ref={pass} name="password" type="password" className="password field" autoComplete="new-password" aria-label="Password" placeholder="Password" disabled={isSigningUp || isGoogleSigningUp} />
                        <div className="input-group">
                            <input onChange={handleChange} ref={cnfmPass} name="confirmPassword" type="password" className="confirm-password field" autoComplete="new-password" aria-label="Confirm password" placeholder="Confirm password" disabled={isSigningUp || isGoogleSigningUp} />

                            <div className="invalid-feedback pb-2 fw-bold">
                                Please Match Password With Confirm Password.
                            </div>
                        </div>

                        {
                            inputs.password.length > 0 && <>
                                <PasswordChecklist
                                    rules={["minLength", "specialChar", "number", "capital"]}
                                    minLength={6}
                                    value={inputs.password}
                                    onChange={(isValid) => {

                                        if (pass.current.value.length > 0) {
                                            if (isValid) {
                                                pass.current.classList.remove('is-invalid')

                                            } else {
                                                pass.current.classList.add('is-invalid')

                                            }
                                        }

                                    }}
                                    className="my-3"
                                />
                            </>
                        }

                        {/* <input onChange={handleChange} name="DOB" className="dob field" type="text" placeholder="DD/MM/YYYY" /> */}
                        <label className="auth-field-label" htmlFor="signup-dob">Date of birth</label>
                        <DatePicker
                            id="signup-dob"
                            selected={dobDate}
                            onChange={date => {
                                setDobDate(date)
                                if (!date) return
                                setInputs({...inputs, DOB: format(date, 'dd/MM/yyyy')})
                            }}
                            maxDate={new Date()}
                            showYearDropdown
                            showMonthDropdown
                            dropdownMode="select"
                            dateFormat="dd/MM/yyyy"
                            placeholderText="DD/MM/YYYY"
                            name="DOB"
                            className="field w-100"
                            disabled={isSigningUp || isGoogleSigningUp}
                            
                        />


                        <div className="gender-container">
                            <div className="field-title">Gender</div>
                            <div className="radio-container">
                                <label htmlFor="genderMale" className="gender-option">
                                    <input onFocus={handleChange} onChange={handleChange} type="radio" id="genderMale" name="gender" value="male" disabled={isSigningUp || isGoogleSigningUp}></input>
                                    <span>Male</span>
                                </label>
                                <label htmlFor="genderFemale" className="gender-option">
                                    <input onFocus={handleChange} onChange={handleChange} type="radio" name="gender" id="genderFemale" value="female" disabled={isSigningUp || isGoogleSigningUp}></input>
                                    <span>Female</span>
                                </label>
                                <label htmlFor="genderCustom" className="gender-option">
                                    <input onFocus={handleChange} onChange={handleChange} type="radio" name="gender" id="genderCustom" value="custom" disabled={isSigningUp || isGoogleSigningUp}></input>
                                    <span>Custom</span>
                                </label>
                            </div>
                        </div>
                        <p className="auth-error" role="alert">{error.message || authError}</p>

                        <input 
                            onClick={handleSubmit} 
                            type="submit" 
                            className={`submit-button field ${isSigningUp ? 'disabled' : ''}`} 
                            value={isSigningUp ? "Signing up..." : "Sign up"}
                            disabled={isSigningUp || isGoogleSigningUp}
                            style={{ opacity: isSigningUp || isGoogleSigningUp ? 0.6 : 1, cursor: isSigningUp || isGoogleSigningUp ? 'not-allowed' : 'pointer' }}
                        />

                        {/* Divider */}
                        <div className="divider-container my-3">
                            <div className="divider-line"></div>
                            <span className="divider-text">OR</span>
                            <div className="divider-line"></div>
                        </div>

                        {/* Google button (drawn by Google Identity Services) */}
                        <div
                            ref={googleButtonRef}
                            className="google-signup-slot"
                            aria-busy={isGoogleSigningUp}
                            style={{
                                width: '100%',
                                display: 'flex',
                                justifyContent: 'center',
                                marginTop: '10px',
                                minHeight: '44px',
                                opacity: isGoogleSigningUp ? 0.6 : 1,
                                pointerEvents: isGoogleSigningUp ? 'none' : 'auto'
                            }}
                        />

                    </div>

                    <div onClick={closeSignup} className="login-button">
                        Already have an account? <strong>Log in</strong>
                    </div>
                </div>
                <div className="text-center">
                    <button type="button" onClick={handlePortfolioClick} className="auth-portfolio-link">
                        View Ikram&apos;s Portfolio <i className="fas fa-arrow-right" aria-hidden="true"></i>
                    </button>
                </div>

            </div>
        </Fragment>
    )
}

export default SignUP;