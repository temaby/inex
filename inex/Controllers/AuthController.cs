using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using inex.Infrastructure;
using inex.Services.Models.Records.Auth;
using inex.Services.Options;
using inex.Services.Services.Auth;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace inex.Controllers;

[Route("api/auth")]
[Produces("application/json")]
[ApiController]
public class AuthController : ControllerBase
{
    private readonly IAuthService _authService;
    private readonly JwtOptions _jwt;
    private readonly IHostEnvironment _env;

    public AuthController(IAuthService authService, IOptions<JwtOptions> jwtOptions, IHostEnvironment env)
    {
        _authService = authService;
        _jwt = jwtOptions.Value;
        _env = env;
    }

    /// <summary>Register a new user account</summary>
    [HttpPost("register")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.AuthFixedWindow)]
    [ProducesResponseType(typeof(TokenResponse), StatusCodes.Status200OK)]
    public async Task<ActionResult<TokenResponse>> Register([FromBody] RegisterRequest request, CancellationToken ct)
    {
        var result = await _authService.RegisterAsync(request, ct);
        SetRefreshTokenCookie(result.RefreshToken);
        return Ok(new TokenResponse(result.AccessToken, result.ExpiresIn));
    }

    /// <summary>Authenticate with email and password</summary>
    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.AuthFixedWindow)]
    [ProducesResponseType(typeof(TokenResponse), StatusCodes.Status200OK)]
    public async Task<ActionResult<TokenResponse>> Login([FromBody] LoginRequest request, CancellationToken ct)
    {
        var result = await _authService.LoginAsync(request, ct);
        SetRefreshTokenCookie(result.RefreshToken);
        return Ok(new TokenResponse(result.AccessToken, result.ExpiresIn));
    }

    /// <summary>
    /// Issue a new access token using the httpOnly refresh token cookie.
    /// Implements token rotation — the old refresh token is invalidated.
    /// </summary>
    [HttpPost("refresh")]
    [AllowAnonymous]
    [ProducesResponseType(typeof(TokenResponse), StatusCodes.Status200OK)]
    public async Task<ActionResult<TokenResponse>> Refresh(CancellationToken ct)
    {
        var refreshToken = Request.Cookies["refreshToken"];
        if (string.IsNullOrEmpty(refreshToken))
            return Unauthorized();

        var result = await _authService.RefreshAsync(refreshToken, ct);
        SetRefreshTokenCookie(result.RefreshToken);
        return Ok(new TokenResponse(result.AccessToken, result.ExpiresIn));
    }

    /// <summary>Revoke the current session and clear the refresh token cookie</summary>
    [HttpPost("logout")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> Logout(CancellationToken ct)
    {
        var refreshToken = Request.Cookies["refreshToken"];
        if (!string.IsNullOrEmpty(refreshToken))
            await _authService.RevokeAsync(refreshToken, ct);

        ClearRefreshTokenCookie();
        return NoContent();
    }

    /// <summary>Return the profile of the currently authenticated user.</summary>
    [HttpGet("me")]
    [Authorize]
    [ProducesResponseType(typeof(UserProfile), StatusCodes.Status200OK)]
    public async Task<ActionResult<UserProfile>> Me(CancellationToken ct)
    {
        var userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var email = User.FindFirstValue(JwtRegisteredClaimNames.Email)!;
        var username = User.FindFirstValue(JwtRegisteredClaimNames.Name)!;
        var currencyId = int.TryParse(User.FindFirstValue("currency_id"), out var cid) ? cid : 0;
        var languageCode = User.FindFirstValue("language_code");
        if (string.IsNullOrEmpty(languageCode)) languageCode = null;

        var accountingMode = await _authService.GetInternalTransferAccountingModeAsync(userId, ct);
        return Ok(new UserProfile(userId, username, email, currencyId, languageCode, accountingMode));
    }

    /// <summary>Return the current user's active linked-account relationship state.</summary>
    [HttpGet("link-state")]
    [Authorize]
    [ProducesResponseType(typeof(UserAccountLinkState), StatusCodes.Status200OK)]
    public async Task<ActionResult<UserAccountLinkState>> GetLinkState(CancellationToken ct)
    {
        var userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        return Ok(await _authService.GetUserAccountLinkStateAsync(userId, ct));
    }

    /// <summary>Update the current user's username and preferred currency</summary>
    [HttpPut("me")]
    [Authorize]
    [ProducesResponseType(typeof(TokenResponse), StatusCodes.Status200OK)]
    public async Task<ActionResult<TokenResponse>> UpdateProfile([FromBody] UpdateProfileRequest request, CancellationToken ct)
    {
        var userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var result = await _authService.UpdateProfileAsync(userId, request, ct);
        SetRefreshTokenCookie(result.RefreshToken);
        return Ok(new TokenResponse(result.AccessToken, result.ExpiresIn));
    }

    /// <summary>Change the current user's password</summary>
    [HttpPost("change-password")]
    [Authorize]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> ChangePassword([FromBody] ChangePasswordRequest request, CancellationToken ct)
    {
        var userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        await _authService.ChangePasswordAsync(userId, request, ct);
        return NoContent();
    }

    // ── Private helpers ──

    private void SetRefreshTokenCookie(string token)
    {
        Response.Cookies.Append("refreshToken", token, new CookieOptions
        {
            HttpOnly = true,
            Secure = !_env.IsDevelopment(),
            SameSite = SameSiteMode.Strict,
            Expires = DateTimeOffset.UtcNow.AddDays(_jwt.RefreshTokenExpiryDays),
            // Scope cookie to auth endpoints — frontend never needs to read it
            Path = "/api/auth"
        });
    }

    private void ClearRefreshTokenCookie()
    {
        Response.Cookies.Delete("refreshToken", new CookieOptions
        {
            HttpOnly = true,
            Secure = !_env.IsDevelopment(),
            SameSite = SameSiteMode.Strict,
            Path = "/api/auth"
        });
    }
}
