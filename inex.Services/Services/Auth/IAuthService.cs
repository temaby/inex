using inex.Data.Models;
using inex.Services.Models.Records.Auth;

namespace inex.Services.Services.Auth;

public interface IAuthService
{
    Task<AuthResult> RegisterAsync(RegisterRequest request, CancellationToken ct = default);
    Task<AuthResult> LoginAsync(LoginRequest request, CancellationToken ct = default);
    Task<AuthResult> RefreshAsync(string refreshToken, CancellationToken ct = default);
    Task RevokeAsync(string refreshToken, CancellationToken ct = default);
    Task<UserAccountLinkState> GetUserAccountLinkStateAsync(int userId, CancellationToken ct = default);
    Task<InternalTransferAccountingMode> GetInternalTransferAccountingModeAsync(int userId, CancellationToken ct = default);
    Task<AuthResult> UpdateProfileAsync(int userId, UpdateProfileRequest request, CancellationToken ct = default);
    Task ChangePasswordAsync(int userId, ChangePasswordRequest request, CancellationToken ct = default);
}
