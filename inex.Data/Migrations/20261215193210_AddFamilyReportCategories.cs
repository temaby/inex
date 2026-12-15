using System;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace inex.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddFamilyReportCategories : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddUniqueConstraint(
                name: "AK_category__id_user",
                table: "category",
                columns: new[] { "category_pk", "user_fk" });

            migrationBuilder.CreateTable(
                name: "family_report_category",
                columns: table => new
                {
                    family_report_category_pk = table.Column<int>(type: "int", nullable: false)
                        .Annotation("MySql:ValueGenerationStrategy", MySqlValueGenerationStrategy.IdentityColumn),
                    owner_user_fk = table.Column<int>(type: "int", nullable: false),
                    name = table.Column<string>(type: "varchar(255)", maxLength: 255, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    normalized_name = table.Column<string>(type: "varchar(255)", maxLength: 255, nullable: false, collation: "utf8mb4_bin")
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    type = table.Column<int>(type: "int", nullable: false),
                    sort_order = table.Column<int>(type: "int", nullable: false),
                    is_active = table.Column<bool>(type: "tinyint(1)", nullable: false),
                    revision = table.Column<Guid>(type: "char(36)", nullable: false, collation: "ascii_general_ci"),
                    created = table.Column<DateTime>(type: "timestamp", nullable: false, defaultValueSql: "CURRENT_TIMESTAMP"),
                    updated = table.Column<DateTime>(type: "timestamp", nullable: false, defaultValueSql: "CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"),
                    created_by = table.Column<int>(type: "int", nullable: true),
                    updated_by = table.Column<int>(type: "int", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_family_report_category", x => x.family_report_category_pk);
                    table.UniqueConstraint("AK_family_report_category__id_owner", x => new { x.family_report_category_pk, x.owner_user_fk });
                    table.CheckConstraint("CK_family_report_category__name", "CHAR_LENGTH(`normalized_name`) > 0");
                    table.CheckConstraint("CK_family_report_category__sort_order", "`sort_order` >= 0");
                    table.CheckConstraint("CK_family_report_category__type", "`type` IN (1, 2)");
                    table.ForeignKey(
                        name: "family_report_category__user__FK",
                        column: x => x.owner_user_fk,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateTable(
                name: "family_report_category_mapping",
                columns: table => new
                {
                    owner_user_fk = table.Column<int>(type: "int", nullable: false),
                    source_category_fk = table.Column<int>(type: "int", nullable: false),
                    source_user_fk = table.Column<int>(type: "int", nullable: false),
                    family_report_category_fk = table.Column<int>(type: "int", nullable: false),
                    include_descendants = table.Column<bool>(type: "tinyint(1)", nullable: false),
                    created = table.Column<DateTime>(type: "timestamp", nullable: false, defaultValueSql: "CURRENT_TIMESTAMP"),
                    updated = table.Column<DateTime>(type: "timestamp", nullable: false, defaultValueSql: "CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"),
                    created_by = table.Column<int>(type: "int", nullable: true),
                    updated_by = table.Column<int>(type: "int", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_family_report_category_mapping", x => new { x.owner_user_fk, x.source_category_fk });
                    table.ForeignKey(
                        name: "family_report_mapping__source_owner__FK",
                        columns: x => new { x.source_category_fk, x.source_user_fk },
                        principalTable: "category",
                        principalColumns: new[] { "category_pk", "user_fk" },
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "family_report_mapping__target_owner__FK",
                        columns: x => new { x.family_report_category_fk, x.owner_user_fk },
                        principalTable: "family_report_category",
                        principalColumns: new[] { "family_report_category_pk", "owner_user_fk" },
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateIndex(
                name: "UX_family_report_category__owner_type_name",
                table: "family_report_category",
                columns: new[] { "owner_user_fk", "type", "normalized_name" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_family_report_mapping__target_owner",
                table: "family_report_category_mapping",
                columns: new[] { "family_report_category_fk", "owner_user_fk" });

            migrationBuilder.CreateIndex(
                name: "IX_family_report_mapping__source_owner",
                table: "family_report_category_mapping",
                columns: new[] { "source_category_fk", "source_user_fk" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "family_report_category_mapping");

            migrationBuilder.DropTable(
                name: "family_report_category");

            migrationBuilder.DropUniqueConstraint(
                name: "AK_category__id_user",
                table: "category");
        }
    }
}
