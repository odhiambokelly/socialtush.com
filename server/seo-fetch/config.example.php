<?php
// Copy to config.php next to fetch.php and dfs.php on the server. Never commit config.php.
return [
    // Google Cloud API key with only the "PageSpeed Insights API" enabled.
    'psi_key' => '',
    'cf_radar_token' => '',   // free Cloudflare API token with "User Details: Read" (for country ranks and site categories)
    // SerpApi key, free plan (https://serpapi.com/manage-api-key): live Google results on /seo. Leave empty to hide that tool.
    'serpapi_key' => '',
    // DataForSEO API login and API password (dashboard > API Access; not the account password).
    'dfs_login' => '',
    'dfs_password' => '',
    // Spending caps in US dollars per UTC day: whole site, and each visitor.
    'dfs_daily_budget_usd' => 1.00,
    'dfs_visitor_budget_usd' => 0.25,
];
