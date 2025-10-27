import React, { useState, useCallback, useEffect } from 'react';

// Global variables provided by the execution environment
const apiKey = ""; 
const API_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent";

// =================================================================
// --- SIMULATED BACKEND SERVICE (Core Gemini API Logic) ---
// Note: This logic remains unchanged as it is the "backend" part.
// =================================================================

const MAX_RETRIES = 5;
const INITIAL_DELAY_MS = 1000;

/**
 * Robust fetch wrapper with exponential backoff for API calls.
 */
async function fetchWithBackoff(url, options, retries = 0) {
    try {
        const response = await fetch(url, options);
        
        if ((response.status === 429 || !response.ok) && retries < MAX_RETRIES) {
            if (response.status < 500 && response.status !== 429) {
                throw new Error(`HTTP error! Status: ${response.status}`);
            }
            
            const delay = INITIAL_DELAY_MS * (2 ** retries) + Math.random() * 1000;
            console.warn(`API call failed (Status: ${response.status}). Retrying in ${Math.round(delay / 1000)}ms...`);
            await new Promise(resolve => setTimeout(resolve, delay));
            return fetchWithBackoff(url, options, retries + 1);
        }
        
        if (!response.ok) {
             throw new Error(`HTTP error! Status: ${response.status}`);
        }
        return response;
    } catch (error) {
        if (retries < MAX_RETRIES && error.message.includes('Failed to fetch')) {
            const delay = INITIAL_DELAY_MS * (2 ** retries) + Math.random() * 1000;
            console.warn(`Network error. Retrying in ${Math.round(delay / 1000)}ms...`);
            await new Promise(resolve => setTimeout(resolve, delay));
            return fetchWithBackoff(url, options, retries + 1);
        }
        throw error;
    }
}


/**
 * Fetches the real-time exchange rate between two currencies using the Gemini API
 * with Google Search grounding.
 */
async function getExchangeRate(fromCurrency, toCurrency) {
    
    const userQuery = `Current real-time spot price of 1 ${fromCurrency} in ${toCurrency}.`;
    const systemPrompt = `You are a dedicated financial data extraction bot. The user wants the exchange rate between two currencies. Your response MUST be a single, short sentence that clearly states the numerical rate only. For example: "The rate is 3,500.25." Use Google Search to find the latest real-time rate. Do not include any promotional text, disclaimers, or historical context.`;
    
    const payload = {
        contents: [{ parts: [{ text: userQuery }] }],
        tools: [{ "google_search": {} }],
        systemInstruction: {
            parts: [{ text: systemPrompt }]
        },
    };

    try {
        const response = await fetchWithBackoff(`${API_URL}?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const result = await response.json();
        const candidate = result.candidates?.[0];

        if (!candidate || !candidate.content?.parts?.[0]?.text) {
            return { error: "API returned an empty or malformed response." };
        }

        const text = candidate.content.parts[0].text;
        
        // Regex to find a number which may contain commas or dots (e.g., 3,500.25 or 0.00012)
        const rateMatch = text.match(/(\d{1,3}(,\d{3})*(\.\d+)?|\d+(\.\d+)?)/);
        
        if (rateMatch) {
            const rateString = rateMatch[0].replace(/,/g, ''); // Remove commas for reliable parsing
            const rate = parseFloat(rateString);
            
            if (isNaN(rate) || rate <= 0) {
                return { error: `Could not parse a valid numerical rate from the model's output: "${text}"` };
            }
            return { rate };

        } else {
            return { error: `Model response was received but a numerical rate could not be extracted. Response: "${text}"` };
        }

    } catch (e) {
        console.error("Gemini API call failed after multiple retries:", e);
        return { error: `Failed to connect to the rate service. (${e.message})` };
    }
}


// =================================================================
// --- UI SUB-COMPONENTS ---
// =================================================================

const CURRENCIES = ['ETH', 'USD', 'BTC', 'EUR'];

const CurrencyInput = ({ label, value, amount, setAmount, setCurrency, isInputDisabled }) => (
    <div className="p-4 bg-gray-100 rounded-lg shadow-inner">
        <label className="text-sm font-medium text-gray-600 block mb-2">{label}</label>
        <div className="flex items-center space-x-3">
            <input
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.0"
                disabled={isInputDisabled}
                className="flex-grow p-2 text-2xl font-mono border-none bg-transparent focus:outline-none disabled:opacity-75"
            />
            <select
                value={value}
                onChange={(e) => setCurrency(e.target.value)}
                disabled={isInputDisabled}
                className="p-2 text-md font-semibold bg-white border border-gray-300 rounded-lg shadow-sm focus:ring-blue-500 focus:border-blue-500 disabled:opacity-75"
            >
                {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
        </div>
    </div>
);


// =================================================================
// --- PAGE COMPONENTS ---
// 1. The original swap logic, now renamed.
// =================================================================

function DEXSwap() {
    const [fromCurrency, setFromCurrency] = useState('ETH');
    const [toCurrency, setToCurrency] = useState('USD');
    const [fromAmount, setFromAmount] = useState('');
    const [toAmount, setToAmount] = useState('0.00');
    const [currentRate, setCurrentRate] = useState(null);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState(null);

    const formatAmount = (amount) => {
        // Simple formatter: round to 4 decimals and remove trailing zeros
        return parseFloat(amount).toFixed(4).replace(/\.?0+$/, "");
    };

    const handleSwapCurrencies = useCallback(() => {
        setFromCurrency(toCurrency);
        setToCurrency(fromCurrency);
        setCurrentRate(null); 
        setFromAmount(toAmount === '0.00' ? '' : toAmount); 
        setToAmount(fromAmount === '' ? '0.00' : formatAmount(fromAmount));
    }, [fromCurrency, toCurrency, fromAmount, toAmount]);

    const handleFromAmountChange = useCallback((value) => {
        setError(null);
        setFromAmount(value);
        const floatValue = parseFloat(value);

        if (currentRate && floatValue > 0) {
            const calculatedAmount = floatValue * currentRate;
            setToAmount(formatAmount(calculatedAmount));
        } else {
            setToAmount('0.00');
        }
    }, [currentRate]);


    const fetchRate = async (e) => {
        e.preventDefault(); 
        
        const amount = parseFloat(fromAmount);
        if (isNaN(amount) || amount <= 0) {
            setError("Please enter a valid amount to swap.");
            return;
        }

        if (fromCurrency === toCurrency) {
            setError("Cannot swap identical currencies.");
            return;
        }

        setError(null);
        setIsLoading(true);
        setCurrentRate(null); 

        try {
            const response = await getExchangeRate(fromCurrency, toCurrency);
            
            if (response.error) {
                setError(response.error);
                setToAmount('0.00');
            } else {
                setCurrentRate(response.rate);
                const calculatedAmount = amount * response.rate;
                setToAmount(formatAmount(calculatedAmount));
            }

        } catch (err) {
            console.error("Rate fetch error:", err); 
            setError("An unexpected network error occurred while fetching the rate.");
        } finally {
            setIsLoading(false);
        }
    };
    
    useEffect(() => {
        handleFromAmountChange(fromAmount);
    }, [currentRate, fromAmount, handleFromAmountChange]);


    const RateDisplay = () => {
        if (currentRate) {
            return (
                <div className="text-sm font-medium text-gray-500 mt-4 p-2 bg-gray-100 rounded-lg text-center">
                    Exchange Rate: 1 {fromCurrency} = <span className="font-semibold text-green-600">{formatAmount(currentRate)}</span> {toCurrency}
                </div>
            );
        }
        return null;
    }

    return (
        <div className="w-full max-w-sm bg-gray-800 p-6 rounded-2xl shadow-2xl border-2 border-indigo-500">
            <header className="text-center mb-6">
                <h1 className="text-3xl font-bold text-white mb-1">DEX Swap</h1>
                <p className="text-gray-400">Trade tokens instantly</p>
            </header>

            <form onSubmit={fetchRate}>
                <CurrencyInput
                    label="You sell"
                    value={fromCurrency}
                    amount={fromAmount}
                    setAmount={handleFromAmountChange}
                    setCurrency={setFromCurrency}
                    isInputDisabled={isLoading}
                />

                <div className="flex justify-center my-4">
                    <button 
                        type="button" 
                        onClick={handleSwapCurrencies} 
                        disabled={isLoading}
                        className="p-2 bg-indigo-600 rounded-full text-white hover:bg-indigo-500 transition duration-150 ease-in-out disabled:opacity-50 disabled:cursor-not-allowed transform hover:rotate-180"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
                        </svg>
                    </button>
                </div>

                <div className="p-4 bg-gray-100 rounded-lg shadow-inner">
                    <label className="text-sm font-medium text-gray-600 block mb-2">You receive (Estimated)</label>
                    <div className="flex items-center space-x-3">
                        <input
                            type="text"
                            value={toAmount}
                            readOnly
                            className="flex-grow p-2 text-2xl font-mono text-gray-700 border-none bg-transparent focus:outline-none"
                        />
                        <select
                            value={toCurrency}
                            onChange={(e) => setToCurrency(e.target.value)}
                            disabled={isLoading}
                            className="p-2 text-md font-semibold bg-white border border-gray-300 rounded-lg shadow-sm focus:ring-blue-500 focus:border-blue-500 disabled:opacity-75"
                        >
                            {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                    </div>
                </div>
                
                <RateDisplay />

                <button 
                    type="submit"
                    disabled={isLoading || !fromAmount || fromCurrency === toCurrency}
                    className="mt-6 w-full flex justify-center items-center py-3 px-4 border border-transparent text-lg font-bold rounded-xl shadow-lg text-white bg-green-500 hover:bg-green-600 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-400 transition duration-150 ease-in-out disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    <span id="buttonText">{isLoading ? 'Fetching Rate...' : 'Get Quote & Swap'}</span>
                    {isLoading && (
                        <div className="loading-spinner ml-2 border-white" style={{
                            borderTopColor: 'transparent',
                            borderRightColor: 'white',
                            borderBottomColor: 'white',
                            borderLeftColor: 'white',
                            width: '24px',
                            height: '24px',
                            borderRadius: '50%',
                            border: '3px solid',
                            animation: 'spin 1s linear infinite'
                        }}></div>
                    )}
                </button>
            </form>

            {error && (
                <div className="bg-red-700 text-white p-3 rounded-lg mt-4 text-sm text-center font-medium">
                    {error}
                </div>
            )}
        </div>
    );
}

// 2. Placeholder component for the NFT Marketplace page
const NFTMarketplacePage = () => (
    <div className="w-full max-w-lg bg-gray-800 p-10 rounded-2xl shadow-2xl border-2 border-indigo-500 text-center">
        <h2 className="text-3xl font-bold text-white mb-4">NFT Marketplace Home</h2>
        <p className="text-gray-400 mb-6">This is your main NFT browsing and listing area. Navigate to 'Swap' to trade tokens!</p>
        <div className="grid grid-cols-2 gap-4 text-white">
            <div className="p-4 bg-gray-700 rounded-lg">Browse NFTs</div>
            <div className="p-4 bg-gray-700 rounded-lg">List NFT</div>
            <div className="p-4 bg-gray-700 rounded-lg col-span-2">Wallet Connect Status: Connected</div>
        </div>
    </div>
);


// =================================================================
// --- MAIN APPLICATION (App Component with Routing) ---
// 3. The new main App component that handles page switching.
// =================================================================

function App() {
    const [currentPage, setCurrentPage] = useState('nft-marketplace'); 

    const getPageContent = () => {
        switch (currentPage) {
            case 'swap':
                return <DEXSwap />;
            case 'nft-marketplace':
            default:
                return <NFTMarketplacePage />;
        }
    };

    const NavButton = ({ page, label }) => {
        const isActive = currentPage === page;
        return (
            <button
                onClick={() => setCurrentPage(page)}
                className={`py-2 px-4 rounded-lg font-semibold transition-colors duration-200 ${
                    isActive
                        ? 'bg-indigo-600 text-white shadow-lg'
                        : 'text-gray-400 hover:bg-gray-700 hover:text-white'
                }`}
            >
                {label}
            </button>
        );
    };

    return (
        <div className="min-h-screen bg-gray-900 font-sans flex flex-col items-center p-4">
            
            {/* Header and Navigation */}
            <header className="w-full max-w-lg mb-8">
                <h1 className="text-5xl font-extrabold text-white text-center mb-4">
                    Web3 Hub
                </h1>
                <nav className="flex justify-center space-x-4 p-2 bg-gray-800 rounded-xl shadow-xl border border-gray-700">
                    <NavButton page="nft-marketplace" label="NFT Marketplace" />
                    <NavButton page="swap" label="Swap Tokens" />
                </nav>
            </header>

            {/* Main Content Area */}
            <main className="flex justify-center flex-grow py-8">
                {getPageContent()}
            </main>

            <style jsx>{`
                @keyframes spin {
                    0% { transform: rotate(0deg); }
                    100% { transform: rotate(360deg); }
                }
            `}</style>
        </div>
    );
}

export default App;
